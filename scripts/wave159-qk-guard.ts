#!/usr/bin/env tsx
/**
 * scripts/wave159-qk-guard.ts — wave 159, round QZ, lane QK. THE SELLER MEETING KIT AND THE PRESENTATION VIDEO.
 *
 * Gates: QZ23 (the box / digital kit boundary: no deck in the seller's box, no buyer kit, no private figure), QZ24 (the full
 * presentation first, then a chapter every other day; short notice keeps the full substance; playable links and thumbnails; the
 * 9:16 reel), QZ25 / Z15 (personal video, slide-narrated chapter, live D-ID turn and live backup face each leave a DISTINCT receipt
 * under the right face and voice grant, and the voice is booked once), Z16 (a revoked face or voice grant stops the render), RA09
 * (a seller with no questionnaire or different facts still gets a full, different kit; the buyer case is distinct) and the
 * EVAL-SPEC case EV-FACT-03 N ("no private seller net-sheet figure appears in the seller box kit or any shared artifact").
 *
 * Every check DRIVES a product door on SIMULATED data: lib/listing-presentation/box-kit-pieces.ts sellerBoxKitPieceInputs and
 * assembleSellerBoxKit, lib/listing-presentation/meeting-kit.ts netSheetInput, lib/listing-presentation/section-drip.ts
 * (describeSectionRunway, sellerChapterOrder, composeSectionEmail), lib/listing-presentation/section-narration.ts,
 * lib/video/duration-model.ts durationMetadata, lib/did/index.ts generateVideo, lib/did/live-session-metering.ts
 * bookLiveAgentSpokenReply and lib/providers/simli/client.ts mintSimliSessionToken — on scripts/in-memory-supabase.ts with
 * COUNTED provider seams (every D-ID POST, every ElevenLabs synthesis, every Simli mint). No provider, database or network is reached.
 *
 * RED AT BASE: W159QK_ROOT=<the round-QZ base tree> loads that tree's modules. Every check named NEGATIVE is red there; the
 * POSITIVE checks marked "(absent at base)" are red there too; HOLDS checks are regressions that already held at base.
 *
 * Result line: WAVE159_QK_PASS / WAVE159_QK_FAIL, then "N passed, M failed", then BLIND SPOTS.
 */
import { registerHooks } from "node:module"
import { existsSync, statSync, readFileSync } from "node:fs"
import { pathToFileURL } from "node:url"
import { join } from "node:path"
import { memSupabase, type MemClient } from "./in-memory-supabase"
import { mentionsFigure, figureFinderControl } from "./figure-absence"
import { stripComments } from "./strip-comments"

const ROOT = process.env.W159QK_ROOT || process.cwd()
let passed = 0, failed = 0
const fails: string[] = []
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; console.log(`  ✓ ${name}`) } else { failed++; fails.push(name); console.log(`  ✗ ${name}${detail === undefined ? "" : ` — ${JSON.stringify(detail)?.slice(0, 600)}`}`) }
}
const section = (s: string) => console.log(`\n═══ ${s} ═══`)

// ═══ seams (installed BEFORE any product module loads) ═════════════════════════════════════════════════════════════════════
const G = globalThis as any
G.__QK = { mem: null as MemClient | null, didPosts: [] as any[], el: 0, simli: 0 }
const OVERRIDE: Record<string, string> = {
  "lib/supabase/service.ts": "export function createServiceClient(){ return globalThis.__QK.mem }",
  "lib/supabase/server.ts": "export async function createClient(){ return globalThis.__QK.mem }; export async function createServerClient(){ return globalThis.__QK.mem }",
  "lib/agentic-os/connector-gateway.ts": `export async function callConnector(req){ const S = globalThis.__QK
    if (req.connector === 'did') { if ((req.method ?? 'GET') === 'GET') return { ok: true, status: 200, data: { status: 'done', result_url: 'https://d-id.example.test/r.mp4' }, headers: {}, drift: null, error: null }
      S.didPosts.push({ path: req.path, headers: { ...(req.headers ?? {}) }, body: req.body })
      return { ok: true, status: 201, data: { id: 'tlk_' + S.didPosts.length }, headers: {}, drift: null, error: null } }
    if (req.connector === 'simli') { S.simli++; return { ok: true, status: 200, data: { session_token: 'simli-token-' + S.simli }, headers: {}, drift: null, error: null } }
    if (req.connector === 'elevenlabs') { S.el++; return { ok: true, status: 200, data: {}, headers: {}, drift: null, error: null } }
    return { ok: false, status: 599, data: null, headers: {}, drift: null, error: 'fixture: unmodelled connector ' + req.connector } }`,
  "lib/remotion/media-host.ts": "export async function hostRenderedMedia(_s, path, _b, _ct, bucket = 'video-assets'){ return 'https://public.example.test/' + bucket + '/' + path }",
}
const REPLACE: Record<string, string> = {
  "lib/providers/elevenlabs/client.ts": `export async function convertSpeech(){ globalThis.__QK.el++; return { ok: true, status: 200, data: new Uint8Array([7,7,7]) } }
    export async function convertSpeechWithTimestamps(){ globalThis.__QK.el++; return { ok: true, status: 200, data: { audioBase64: 'BwcH', alignment: null } } }
    export async function listVoices(){ return { ok: true, status: 200, data: [] } }
    export function elevenLabsVoiceDeleter(){ return null }`,
  "lib/video/verbal-disclosure.ts": "export async function applyBrokerageVerbalDisclosure(_s, a){ return { renderScript: a.script, captionsEnabled: false, stampError: null } }",
  "lib/video/video-render-hold.ts": "export async function evaluateVideoRenderHold(){ return { hold: false } }; export async function stampProjectComplianceHold(){ return { ok: true } }; export function holdErrorMessage(){ return '' }",
  "lib/kernel/brand-compliance.ts": "export async function checkBrandCompliance(){ return { passed: true, violations: [] } }",
  "lib/kernel/notification-engine.ts": "export async function processKernelEvent(){ return {} }",
  "lib/usage/check-cap.ts": "export async function checkUsageCap(){ return { allowed: true } }",
  "lib/usage/log-media-usage.ts": "export async function logMediaUsage(){ return {} }",
}
const BY_SPEC: Record<string, string> = {
  "server-only": "export {}",
  "next/cache": "export function revalidatePath(){}; export function revalidateTag(){}; export function unstable_noStore(){}; export function unstable_cache(f){ return f }",
  "next/headers": "export async function headers(){ return new Map() }; export async function cookies(){ return { get(){}, getAll(){ return [] }, set(){}, delete(){} } }",
}
const dataUrl = (c: string) => `data:text/javascript,${encodeURIComponent(c)}`
const realUrl = (p: string) => pathToFileURL(join(ROOT, p)).href
function aliasPath(rel: string): string | null {
  for (const c of [rel, `${rel}.ts`, `${rel}.tsx`, `${rel}/index.ts`, `${rel}/index.tsx`]) {
    const p = join(ROOT, c)
    if (existsSync(p) && !statSync(p).isDirectory()) return p
  }
  return null
}
registerHooks({
  resolve(spec: string, ctx: any, next: any) {
    if (BY_SPEC[spec] !== undefined) return { url: dataUrl(BY_SPEC[spec]), shortCircuit: true }
    const aliased = spec.startsWith("@/") ? aliasPath(spec.slice(2)) : null
    const r = aliased ? { url: pathToFileURL(aliased).href, shortCircuit: true } : next(spec, ctx)
    if (String(ctx?.parentURL ?? "").startsWith("data:")) return r
    const path = String(r.url ?? "").split("?")[0]
    const rep = Object.keys(REPLACE).find((k) => path === realUrl(k))
    if (rep) return { url: dataUrl(REPLACE[rep]), shortCircuit: true }
    const ov = Object.keys(OVERRIDE).find((k) => path === realUrl(k))
    if (ov) return { url: dataUrl(`export * from ${JSON.stringify(realUrl(ov))}; ${OVERRIDE[ov]}`), shortCircuit: true }
    return r
  },
})
const load = async (p: string): Promise<any> => { try { return await import(pathToFileURL(join(ROOT, p)).href) } catch (e) { console.log(`  (load ${p} failed: ${(e as Error).message.slice(0, 200)})`); return {} } }
const quiet = async (fn: () => Promise<any>): Promise<any> => {
  const w = console.warn, e = console.error, l = console.log, i = console.info
  console.warn = () => {}; console.error = () => {}; console.log = () => {}; console.info = () => {}
  try { return await fn() } finally { console.warn = w; console.error = e; console.log = l; console.info = i }
}
async function drive(fn: () => Promise<any>): Promise<{ r: any; threw: string | null }> {
  try { return { r: await quiet(fn), threw: null } } catch (e) { return { r: undefined, threw: (e as Error)?.message ?? String(e) } }
}
const fn = (m: any, k: string) => typeof m?.[k] === "function"

// ═══ the seller (SIMULATED) ════════════════════════════════════════════════════════════════════════════════════════════════
const T1 = "t-qk-one", U1 = "u-qk-ada", A1 = "a-qk-ada", PID = "p-qk-1", PBUY = "p-qk-buyer", CID = "c-qk-1", EV = "ev-qk-1"
const NOW = new Date("2026-12-07T19:00:00Z")
const ORIGIN = "https://app.example.test"
const BRAND = { primaryColor: "#21445e", accentColor: "#b8873b", brokerageName: "Northgate Home Partners", agentName: "Casey Lindqvist", agentPhone: "555-0142", agentEmail: "casey@northgate.test", licenseLine: "License #SL0055501 (FL)", showEhoMark: true }
const said = (value: unknown, at = "2026-12-01T15:00:00Z") => ({ value, said_by: "seller", said_by_user_id: null, door: "seller_self_booking", at })
const STRENGTH = "The screened back porch and the morning light in the kitchen"
const LIST_PRICES = [498000, 512000, 529000]
const CMA = [495000, 512000, 530000]
const COMPS_SOLD = [489000, 505000, 521000], COMPS_ADJ = [494000, 509000, 523000]
const SELLER_FIGURES = [...new Set([...LIST_PRICES, ...LIST_PRICES.map((p) => p - 5000), ...CMA, ...COMPS_SOLD, ...COMPS_ADJ])]
const figRe = (n: number) => new RegExp(`\\b${String(n).slice(0, -3)},?${String(n).slice(-3)}\\b`)
const ONES = ["", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen"]
const TENS = ["", "", "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"]
const under1000 = (n: number): string => [n >= 100 ? `${ONES[Math.floor(n / 100)]} hundred` : "", n % 100 < 20 ? ONES[n % 100] : `${TENS[Math.floor((n % 100) / 10)]}${n % 10 ? `-${ONES[n % 10]}` : ""}`].filter(Boolean).join(" ")
/** The figure in words, the way a voice or a subtitle would say it (thousands only — every seller figure here is). */
const worded = (n: number) => `${under1000(Math.floor(n / 1000))} thousand`
const wordRe = (n: number) => new RegExp(worded(n).replace(/[- ]/g, "[- ]?"), "i")

function kitFacts(SU: any, o: { answered: boolean; address: string; yearBuilt: number; presentationType?: string }) {
  const answers: Record<string, any> = o.answered ? {
    home_strengths: said(STRENGTH), sale_goals: said("Sell before summer and settle the next place first"),
    preferred_timing: said("1-3_months"), next_home_secured: said("not_yet"), biggest_worry: said("Keeping the house ready for showings with two dogs"), roof_year: said(2021),
  } : {}
  const upgrades = o.answered ? [{ description: "New roof in 2021", completedOn: "2021-06-01", source: SU.describeAnswerSource(answers.roof_year) }] : []
  return {
    brokerageId: T1, runId: null, principalUserId: U1, contactName: o.answered ? "Jordan Ellis" : "Riley Okafor",
    appointment: { at: "2026-12-15T21:00:00Z", zone: "America/Chicago", zoneSource: "booking", status: "scheduled", calendarEventId: EV },
    presentation: { id: PID, brokerage_id: T1, state: "FL", built_at: "2026-12-05T15:00:00Z", created_at: "2026-12-05T15:00:00Z", property_address: o.address, property_data: { county: "Okaloosa" },
      contact_id: CID, appointment_id: EV, presentation_type: o.presentationType ?? "listing", cma_low_value: CMA[0], cma_mid_value: CMA[1], cma_high_value: CMA[2],
      net_sheet: [["aggressive", LIST_PRICES[0]], ["target", LIST_PRICES[1]], ["stretch", LIST_PRICES[2]]].map(([pp, p]) => ({ pricePoint: pp, listPrice: p, estimatedCommission: 0, estimatedClosingCosts: 5000, estimatedSellerProceeds: Number(p) - 5000 })) },
    cma: { report: { created_at: "2026-12-05T15:00:00Z" }, comps: COMPS_SOLD.map((s, i) => ({ id: `comp-${i + 1}`, address: `${10 + i} Egret Court`, status: "closed", salePrice: s, listPrice: s + 4000, adjustedPrice: COMPS_ADJ[i], saleDate: `2026-0${8 + i}-15`, source: "the brokerage's IDX/MLS feed", beds: 3, baths: 2, sqft: 1850 + i * 50, daysOnMarket: 18 + i * 6, adjustments: [] })), notes: [], engineError: null },
    packet: null, upgrades: o.answered ? [{ description: "New roof in 2021", status: null }] : [], channels: { social: [], idxConnected: false, publicSlug: null },
    property: { beds: 3, baths: 2, sqft: 1920, yearBuilt: o.yearBuilt, sourceNote: "County public record", isEstimate: false, source: "public_record" },
    ...(o.answered ? { intake: { answers, status: "partial", upgradesBasis: "seller_upgrades", upgrades,
      sources: Object.fromEntries(Object.entries(answers).map(([k, a]) => [k, SU.describeAnswerSource(a)])),
      prep: { basis: "seller_answers", items: [{ title: "Service the heating and air before the photos", why: "A recent service record answers a buyer's first question about the system.", basis: "your roof year" }] },
      chapter: SU.sellerChapterFacts({ answers, upgrades, upgradesBasis: "seller_upgrades" }), questions: [], unreadable: [] } } : {}),
  }
}
/** Every printed string of a composed piece, as one text (title, cover, pages, disclaimers). */
const textOf = (b: any) => JSON.stringify({ title: b?.input?.title, cover: b?.input?.cover ?? null, pages: b?.input?.pages ?? null, disclaimers: b?.input?.disclaimers ?? [] })
const qrsOf = (b: any): any[] => (b?.input?.pages ?? []).flatMap((p: any) => (p.blocks ?? []).filter((x: any) => x.kind === "qr"))

// ═══ the avatar world (SIMULATED) ══════════════════════════════════════════════════════════════════════════════════════════
const RACHEL = "21m00Tcm4TlvDq8ikWAM" // an ElevenLabs PREMADE voice
const PVC = (code: string) => /product: "pvc", version: "([^"]+)"/.exec(code)?.[1] ?? ""
function avatarWorld(faceGrant: { uses: string[]; revoked?: boolean } | null, voiceRevoked = false, pvcVersion = ""): MemClient {
  const pvc = pvcVersion ? {
    voice_owner_user_id: U1, allowed_uses: ["video_narration", "presentation_clips", "marketing_reels", "standalone_tts", "ai_isa_phone", "live_avatar_agent"],
    expires_at: null, provider: "elevenlabs", provider_product: "pvc", challenge_kind: "provider_generated_challenge", challenge_version: pvcVersion,
    provider_verification_status: "verified", provider_verified_voice_id: "clone-ada", clone_account: "voice_owner_own_account",
    provider_response: { simulated: "SIMULATED provider verification stub (no provider was called)" },
  } : {}
  return memSupabase({
    brokerages: [{ id: T1, plan_tier: "brokerage" }],
    users: [{ id: U1, brokerage_id: T1, user_type: "agent" }],
    agents: [{ id: A1, user_id: U1, brokerage_id: T1, voice_id: "clone-ada", is_active: true }],
    agent_voice_profiles: [{ id: "vp-ada", agent_id: A1, brokerage_id: T1, elevenlabs_voice_id: "clone-ada", training_status: "ready", is_default: true }],
    agent_avatar_assets: [{ id: "twin-ada", agent_id: A1, brokerage_id: T1, did_avatar_id: "avt-ada", status: "ready", is_default: true }],
    // The likeness owner's own on-camera consent (owner ruling 28, 2026-12-23: no face animates without it — lib/did/avatar-consent-gate.ts).
    // Recorded here so these checks judge the FACE GRANT they were written for; SIMULATED (demo data never confers consent).
    agent_did_consents: [{ id: "dc-ada", agent_id: A1, did_consent_id: "SIMULATED-did-consent-ada", consent_text: "SIMULATED", status: "verified", verified_at: "2026-05-01T00:00:00.000Z", language: "en", source_url: null, revoked_at: null, revoked_by_user_id: null }],
    agent_voice_consents: [
      { id: "vc-ada", brokerage_id: T1, agent_id: A1, elevenlabs_voice_id: "clone-ada", consent_version: "voice-consent-2026-11-30.pending", wording_status: "pending_owner_counsel_approval", consented_by_user_id: U1, source: "enrollment", revoked_at: voiceRevoked ? "2026-12-06T10:00:00Z" : null, revoked_by_user_id: voiceRevoked ? U1 : null, ...pvc },
      // THE FACE'S GRANT (Y8 ledger, a pre-ledger row with no twin_grant terms): which uses the owner gave their face for.
      ...(faceGrant ? [{ id: "fg-ada", brokerage_id: T1, agent_id: A1, elevenlabs_voice_id: null, consented_by_user_id: U1, voice_owner_user_id: U1, consented_at: "2026-11-01T10:00:00Z",
        revoked_at: faceGrant.revoked ? "2026-12-06T10:00:00Z" : null, allowed_uses: faceGrant.uses, expires_at: null, twin_grant: null, evidence_sha256: null, likeness_ids: ["avt-ada"] }] : []),
    ],
    vendor_usage_tracking: [], agent_action_ledger: [], video_render_log: [], ai_identity_profiles: [], ai_isa_settings: [], ai_video_projects: [],
  }, { unique: { agent_action_ledger: [["idempotency_key"]] }, uuidIds: true, stampCreatedAt: true })
}
function reset(db: MemClient): MemClient { G.__QK.mem = db; G.__QK.didPosts = []; G.__QK.el = 0; G.__QK.simli = 0; return db }
const vendorRows = (db: MemClient, vendor: string) => (db.tables.vendor_usage_tracking ?? []).filter((r) => r.vendor_name === vendor)
const receipts = (db: MemClient, action: string) => (db.tables.agent_action_ledger ?? []).filter((r) => r.action === action)

process.env.DID_API_KEY = "fixture-did"
process.env.ELEVENLABS_API_KEY = "fixture-el-key-qk"
process.env.SIMLI_API_KEY = "fixture-simli"
process.env.NEXT_PUBLIC_APP_URL = ORIGIN

async function main() {
  console.log(`wave159-qk-guard — ROOT=${ROOT}`)
  const presell = await load("lib/listing-presentation/presell-policy.ts")
  const bkp = await load("lib/listing-presentation/box-kit-pieces.ts")
  const kit = await load("lib/listing-presentation/meeting-kit.ts")
  const SU = await load("lib/cma/seller-upgrades.ts")
  const drip = await load("lib/listing-presentation/section-drip.ts")
  const narr = await load("lib/listing-presentation/section-narration.ts")
  const dm = await load("lib/video/duration-model.ts")
  const did = await load("lib/did/index.ts")
  const live = await load("lib/did/live-session-metering.ts")
  const simli = await load("lib/providers/simli/client.ts")
  // The PVC requirement's version is DERIVED from the registry's source (never pinned here — CLAUDE.md §2), as wave157-g does.
  const contractPath = join(ROOT, "lib/did/contract.ts")
  const pvcVersion = PVC(existsSync(contractPath) ? stripComments(readFileSync(contractPath, "utf8")) : "")

  section("controls — the finders see the defects they were written for")
  check("[control] the figure finder sees a figure in prose and ignores the same digits inside an id or a timestamp (scripts/figure-absence.ts)", figureFinderControl())
  check("[control] the figure pattern sees a seller figure written with and without its comma, and the worded form is what a voice says",
    figRe(512000).test("listed at $512,000") && figRe(512000).test("512000") && !figRe(512000).test("1512,0009") && worded(512000) === "five hundred twelve thousand" && wordRe(495000).test("about four hundred ninety-five thousand"))

  // ═══ §A QZ23 / EV-FACT-03 — the seller's box and the agent's meeting materials are separate ══════════════════════════════
  section("§A QZ23 · the seller's box carries a prep booklet, never the agent's deck; EV-FACT-03 · no private figure in any shared piece")
  const BOX: string[] = Array.isArray(presell.BOX_KIT_PIECES) ? [...presell.BOX_KIT_PIECES] : []
  const PRINTED: string[] = Array.isArray(bkp.SELLER_BOX_KIT_PRINTED) ? [...bkp.SELLER_BOX_KIT_PRINTED] : []
  const MEETING: string[] = Array.isArray(kit.MEETING_KIT_PIECES) ? [...kit.MEETING_KIT_PIECES] : []
  const DECK_KEY = /presentation/i
  check("[control] the deck-key finder sees the agent's deck in the meeting materials (presentation_deck) and the old box key", MEETING.some((k) => DECK_KEY.test(k)) && DECK_KEY.test("pre_listing_presentation"))
  check("QZ23 NEGATIVE · no printed piece of the seller's box is the agent's presentation deck (no key names a presentation)",
    PRINTED.length >= 7 && BOX.length >= 7 && !PRINTED.some((k) => DECK_KEY.test(k)), { PRINTED })
  check("QZ23 POSITIVE (absent at base) · the box opens with the Seller Prep Booklet, named so where a person reads it",
    BOX[0] === "seller_prep_booklet" && presell.BOX_KIT_PIECE_LABEL?.seller_prep_booklet === "Seller Prep Booklet", { first: BOX[0] })
  check("QZ23 HOLDS · the agent's deck, CMA and net sheet stay in the agent's meeting materials (none of them is a printed box piece)",
    ["presentation_deck", "cma_report", "net_sheet"].every((k) => MEETING.includes(k) && !PRINTED.includes(k)), { MEETING })

  const slugFor = (k: string) => `qk-${k}`
  const qr = Object.fromEntries(PRINTED.map((k) => [k, { scanUrl: `${ORIGIN}/api/qr/scan?slug=${slugFor(k)}`, sideInches: bkp.BOX_KIT_QR_SIDE_IN?.[k] ?? 1 }]))
  const fA = kitFacts(SU, { answered: true, address: "41 Heron Point Lane, Seaview FL", yearBuilt: 1998 })
  const fB = kitFacts(SU, { answered: false, address: "7 Larkspur Way, Seaview FL", yearBuilt: 1962 })
  // The caller asks for the old "authorized" pricing mode: the box must still print no figure (the mode is gone — survivor: the
  // agent's private net sheet, meeting-kit netSheetInput).
  const ctx = { brand: BRAND, qr, createdAt: NOW, pricing: "authorized" }
  const compose = (f: any) => { try { return fn(bkp, "sellerBoxKitPieceInputs") ? (bkp.sellerBoxKitPieceInputs(f, ctx) as any[]) : [] } catch (e) { return [{ ok: false, reason: (e as Error).message }] } }
  const boxA = await quiet(async () => compose(fA)), boxB = await quiet(async () => compose(fB))
  check(`QZ23 POSITIVE · every printed piece composes for both sellers (${boxA.length} and ${boxB.length} of ${PRINTED.length})`,
    boxA.length === PRINTED.length && boxB.length === PRINTED.length && [...boxA, ...boxB].every((b) => b.ok), [...boxA, ...boxB].filter((b) => !b.ok).map((b) => [b.piece, b.reason]))
  const bookA = boxA.find((b: any) => b.piece === BOX[0]), bookB = boxB.find((b: any) => b.piece === BOX[0])
  const bookTextA = textOf(bookA)
  check("[control] the deck-title finder sees the old box title", /pre-listing presentation/i.test("Pre-Listing Presentation — 41 Heron Point Lane"))
  check("QZ23 NEGATIVE · no printed piece calls itself the agent's presentation (title, cover or page)",
    boxA.length > 0 && boxA.every((b: any) => !/pre-listing presentation/i.test(textOf(b))), boxA.filter((b: any) => /pre-listing presentation/i.test(textOf(b))).map((b: any) => b.piece))
  const headings = (b: any): string[] => (b?.input?.pages ?? []).map((p: any) => String(p.heading ?? ""))
  const need: Array<[string, RegExp]> = [["the seller's own answers", /what you told us/i], ["the prep plan", /prep plan/i], ["how a CMA is built", /comparative market analysis/i],
    ["the market around the home", /market around your home/i], ["what selling costs", /what selling costs/i], ["how proceeds are worked out", /proceeds/i],
    ["the marketing process", /launch plan/i], ["showings", /showings/i], ["offers", /offers/i], ["what to bring", /what to bring/i], ["the resources page", /your resources/i]]
  const missing = need.filter(([, re]) => !headings(bookA).some((h) => re.test(h))).map(([n]) => n)
  check(`QZ23 POSITIVE · the prep booklet is substantive: ${need.length} kinds of page (answers, prep, market and CMA explained, closing costs, proceeds explained, marketing, showings, offers, what to bring, resources) over ${headings(bookA).length} pages`,
    missing.length === 0 && headings(bookA).length >= 20, { missing, pages: headings(bookA).length })
  const bookQr = qrsOf(bookA)
  check("QZ23 POSITIVE · the booklet's QR is its own minted code, printed at its minted size, and says it opens the guide online",
    bookQr.length === 1 && bookQr[0].scanUrl === qr[BOX[0]]?.scanUrl && Number(bookQr[0].sideInches) >= 1 && /online/i.test(String(bookQr[0].caption ?? "")), bookQr)

  // EV-FACT-03 — the private figures exist (in the agent's net sheet) and reach no shared piece.
  const sheet = fn(kit, "netSheetInput") ? await drive(async () => kit.netSheetInput(fA, BRAND)) : { r: null, threw: "no netSheetInput" }
  const sheetText = JSON.stringify(sheet.r?.input ?? null)
  const inSheet = SELLER_FIGURES.filter((n) => mentionsFigure(sheetText, figRe(n)))
  check(`EV-FACT-03 [control] · the agent's PRIVATE net sheet carries this seller's figures (${inSheet.length} of them) — the figures exist to leak`,
    sheet.r?.ok === true && inSheet.length >= 3, { ok: sheet.r?.ok, threw: sheet.threw, inSheet })
  const leaks = (bs: any[]) => bs.flatMap((b) => SELLER_FIGURES.filter((n) => mentionsFigure(textOf(b), figRe(n)) || mentionsFigure(textOf(b), wordRe(n))).map((n) => `${b.piece}:${n}`))
  check("[control] the leak finder sees a seller figure planted in a piece's text (as digits and as words)",
    leaks([{ piece: "specimen", input: { title: "Your home at $512,000", pages: [] } }]).length === 1 && leaks([{ piece: "specimen", input: { title: "about five hundred twelve thousand", pages: [] } }]).length === 1)
  check("EV-FACT-03 NEGATIVE · asked for the old 'authorized' pricing, NO printed piece of the box carries any private seller figure (list prices, proceeds, CMA range, comparable prices — digits or words)",
    boxA.length > 0 && leaks(boxA).length === 0 && leaks(boxB).length === 0, { A: leaks(boxA).slice(0, 8), B: leaks(boxB).slice(0, 8) })

  // The emailed chapter and the chapter's spoken words (audio and subtitles) — the other shared artifacts.
  if (fn(drip, "composeSectionEmail")) {
    const mail = drip.composeSectionEmail({ agentName: BRAND.agentName, brokerageName: BRAND.brokerageName, propertyAddress: "41 Heron Point Lane, Seaview FL", sectionTitle: "What buyers near you are doing",
      step: 2, totalSteps: 4, portalUrl: `${ORIGIN}/portal/listing-plan/${PID}`, reel: { videoUrl: `${ORIGIN}/v/chapter-2`, thumbnailUrl: `${ORIGIN}/t/chapter-2.jpg` },
      note: "Homes like yours have sold near $512,000 lately.", transcript: "Homes like yours have sold near $512,000 this fall, and the range we see runs from $495,000 to $530,000 depending on condition and timing.",
      fullPresentationUrl: `${ORIGIN}/v/full-presentation` })
    const all = JSON.stringify(mail)
    check("EV-FACT-03 HOLDS · an emailed chapter whose note and transcript name this seller's figures carries none of them (subject, preview, html, text)",
      SELLER_FIGURES.every((n) => !mentionsFigure(all, figRe(n))), SELLER_FIGURES.filter((n) => mentionsFigure(all, figRe(n))))
    // QZ24: the playable link and the real thumbnail, and the on-demand full presentation.
    check("QZ24 POSITIVE · the emailed chapter carries a PLAYABLE link with its real thumbnail, and the whole presentation on demand",
      mail.html.includes(`href="${ORIGIN}/v/chapter-2"`) && mail.html.includes(`src="${ORIGIN}/t/chapter-2.jpg"`) && mail.html.includes(`${ORIGIN}/v/full-presentation`) && mail.text.includes(`${ORIGIN}/v/chapter-2`), { html: mail.html.slice(0, 300) })
    const buyer = drip.composeSectionEmail({ agentName: BRAND.agentName, brokerageName: BRAND.brokerageName, propertyAddress: "41 Heron Point Lane", sectionTitle: "Your plan", step: 1, totalSteps: 3, portalUrl: `${ORIGIN}/portal/x`, reel: null, presentationType: "buyer_consultation" })
    check("RA09 HOLDS · the buyer case is distinct: a buyer consultation's message is about their home-buying plan and names no seller property",
      /home-buying plan/i.test(JSON.stringify(buyer)) && !JSON.stringify(buyer).includes("41 Heron Point"), buyer.subject)
  } else check("composeSectionEmail loads", false)
  if (fn(narr, "buildSectionNarrationScript")) {
    const seller = { strengths: "we put $40,000 into the kitchen and it shows", worry: "selling for under 512,000", goal: "a calm, quick sale", timing: "1-3_months", nextHome: "not_yet", upgrades: ["Kitchen counters ($40,000)"] }
    const keys = ["intro", "credibility", "marketing", "market", "cma", "process", "closing"]
    const spoken = keys.map((k) => String(narr.buildSectionNarrationScript({ sectionKey: k, brokerageName: BRAND.brokerageName, agentName: BRAND.agentName, areaName: "Seaview", seller })?.script ?? "")).join(" ")
    check("EV-FACT-03 NEGATIVE · the chapter narration (what the voice says and the subtitles show) speaks none of the seller's own figures — a bare \"512,000\" in their worry included — as digits or words",
      spoken.length > 200 && !mentionsFigure(spoken, /40,?000/) && !mentionsFigure(spoken, figRe(512000)) && !mentionsFigure(spoken, /forty thousand|five hundred twelve thousand/i), spoken.slice(0, 200))
  } else check("buildSectionNarrationScript loads", false)

  // No buyer kit: the box door refuses a buyer consultation before anything is written.
  if (fn(bkp, "assembleSellerBoxKit")) {
    const db = reset(memSupabase({ listing_presentations: [{ id: PBUY, brokerage_id: T1, agent_user_id: U1, contact_id: CID, presentation_type: "buyer_consultation", property_address: null }], documents: [], artifact_records: [] }, { uuidIds: true, stampCreatedAt: true }))
    const r = await drive(() => bkp.assembleSellerBoxKit({ brokerageId: T1, presentationId: PBUY, actorUserId: U1, actorUserType: "agent" }, { client: db as never, now: NOW }))
    check("QZ23 HOLDS · no buyer kit: the seller box door refuses a buyer consultation and writes nothing",
      r.r?.ok === false && /buyer/i.test(String(r.r?.error ?? "")) && (db.tables.documents ?? []).length === 0, r.r ?? r.threw)
  } else check("assembleSellerBoxKit loads", false)

  // ═══ §B RA09 — a different seller still gets a full, different kit ═════════════════════════════════════════════════════════
  section("§B RA09 · no questionnaire, different facts, short notice: a full and different presentation; the private net sheet stays the agent's")
  check("RA09 POSITIVE · the seller with NO questionnaire still gets the full booklet (as many pages of substance), and it is a different booklet",
    headings(bookB).length >= 20 && textOf(bookB) !== bookTextA && !textOf(bookB).includes(STRENGTH) && textOf(bookB).includes("7 Larkspur Way") && bookTextA.includes(STRENGTH), { pagesB: headings(bookB).length })
  if (fn(drip, "sellerChapterOrder")) {
    const order = (o: Record<string, unknown>) => drip.sellerChapterOrder({ intakeBasis: "seller_upgrades", worryThemes: [], repairsNamed: false, yearBuilt: 2010, appointmentAt: "2026-12-20T21:00:00Z", now: NOW, ...o })
    const plain = order({}), noAns = order({ intakeBasis: "not_answered" }), old = order({ yearBuilt: 1962 }), rush = order({ appointmentAt: "2026-12-08T21:00:00Z" })
    const keysOf = (x: any) => (x?.sections ?? []).map((s: any) => s.key)
    const full = (x: any) => { const k = keysOf(x); return k.length === keysOf(plain).length && new Set(k).size === k.length && k[0] === "intro" && k[k.length - 1] === "closing" }
    const distinct = new Set([plain, noAns, old, rush].map((x) => keysOf(x).join(","))).size
    check(`RA09 POSITIVE · four sellers' situations (deck order, no answers, a 1962 home, a meeting tomorrow) give ${distinct} chapter orders, each keeping every chapter, intro first and strategy last`,
      [plain, noAns, old, rush].every(full) && distinct >= 3 && rush.why.length > 0 && noAns.why.length > 0, { plain: keysOf(plain), noAns: keysOf(noAns), old: keysOf(old), rush: keysOf(rush) })
  } else check("sellerChapterOrder loads", false)

  // ═══ §C QZ24 — full presentation first, then a chapter every other day; short notice keeps the substance; 9:16 ═════════════
  section("§C QZ24 · the chapter calendar, short notice, and the reel's frames")
  if (fn(drip, "describeSectionRunway")) {
    const normal = drip.describeSectionRunway({ appointmentAt: "2026-12-21T21:00:00Z", now: NOW, timeZone: "America/Chicago" })
    const rushed = drip.describeSectionRunway({ appointmentAt: "2026-12-10T21:00:00Z", now: NOW, timeZone: "America/Chicago" })
    const all = (r: any) => [...(r?.scheduledKeys ?? []), ...(r?.withheldKeys ?? [])]
    const covered = (r: any) => new Set((r?.chapters ?? []).flatMap((c: any) => c.covers))
    const days = (normal?.chapters ?? []).map((c: any) => c.daysBefore)
    const alternate = days.length >= 2 && days.every((d: any, i: number) => typeof d === "number" && d % 2 === 1 && (i === 0 || days[i - 1] - d === 2))
    check(`QZ24 POSITIVE · two weeks out, the chapters go on alternate days counted back from the meeting (days before: ${days.join(", ")}) and cover every section once`,
      alternate && covered(normal).size === all(normal).length && all(normal).length >= 5, { days, mode: normal?.mode })
    const longer = (rushed?.chapters ?? []).length < (normal?.chapters ?? []).length
    check(`QZ24 POSITIVE · short notice (3 days) sends FEWER, LONGER chapters (${(rushed?.chapters ?? []).length} vs ${(normal?.chapters ?? []).length}) and drops no section — the full substance`,
      longer && (rushed?.chapters ?? []).length >= 1 && all(rushed).every((k: string) => covered(rushed).has(k)), { mode: rushed?.mode, chapters: (rushed?.chapters ?? []).map((c: any) => c.covers), withheld: rushed?.withheldKeys })
  } else check("describeSectionRunway loads", false)
  if (fn(dm, "durationMetadata")) {
    const props = { sectionKey: "market", title: "What buyers near you are doing", bullets: ["Recorded sales nearby", "How long homes sat"], agentName: BRAND.agentName, brand: { primaryColor: BRAND.primaryColor, accentColor: BRAND.accentColor, brokerageName: BRAND.brokerageName } }
    const wide = dm.durationMetadata("ListingSectionReel")({ props })
    const tall = dm.durationMetadata("ListingSectionReel")({ props: { ...props, placement: "vertical_9x16" } })
    check("QZ24 POSITIVE · the chapter reel renders at 9:16 (1080×1920) from the SAME composition when its props name the placement, and stays 16:9 otherwise",
      tall?.width === 1080 && tall?.height === 1920 && wide?.width === undefined && tall?.durationInFrames === wide?.durationInFrames && wide?.durationInFrames > 0, { wide, tall })
  } else check("durationMetadata loads", false)

  // ═══ §D QZ25 / Z15 / Z16 — distinct receipts per avatar path, the right grant, one voice charge ═══════════════════════════
  section("§D QZ25 / Z15 · personal video, presentation chapter, live D-ID turn and live backup face: distinct receipts, right grants, no double voice")
  const gen = (o: Record<string, unknown>) => drive(() => did.generateVideo({ script: "Here is a short look at what buyers near you are doing this month.", submitOnly: true, voiceId: "clone-ada", actorId: "avt-ada", agentUserId: U1, brokerageId: T1, ...o }))
  const both = ["video_narration", "presentation_clips"]
  if (!fn(did, "generateVideo")) check("generateVideo loads", false)
  else {
    let db = reset(avatarWorld({ uses: both }, false, pvcVersion))
    const p = await gen({ idempotencyKey: "qk:personal" })
    const pr = receipts(db, "video.did.render")[0]
    check("Z15 POSITIVE · a PERSONAL video renders once with the agent's clone through our key: one D-ID submit, one D-ID row, ONE ElevenLabs row (via D-ID)",
      p.r?.videoId === "tlk_1" && G.__QK.didPosts.length === 1 && vendorRows(db, "did").length === 1 && vendorRows(db, "elevenlabs").length === 1 && G.__QK.el === 0, { r: p.r, threw: p.threw, el: vendorRows(db, "elevenlabs").length })
    const c = await gen({ idempotencyKey: "qk:chapter", voiceUse: "presentation_clips" })
    const cr = receipts(db, "video.did.render").find((r) => r !== pr)
    check("Z15 POSITIVE · a PRESENTATION CHAPTER renders under the same twin as its own job, again with exactly one voice row",
      c.r?.videoId === "tlk_2" && G.__QK.didPosts.length === 2 && vendorRows(db, "elevenlabs").length === 2, { r: c.r, threw: c.threw })
    check("Z15 NEGATIVE · the personal video and the presentation chapter do NOT leave the same receipt: each names its own subject and avatar path",
      !!pr && !!cr && pr.subject_type === "did_talk" && cr.subject_type === "presentation_chapter_talk" && pr.detail?.avatar_path === "did_personal_video" && cr.detail?.avatar_path === "slide_narrated_chapter",
      { personal: [pr?.subject_type, pr?.detail?.avatar_path], chapter: [cr?.subject_type, cr?.detail?.avatar_path] })
    const elRows = vendorRows(db, "elevenlabs")
    check("Z15 POSITIVE (absent at base) · every receipt carries the plan it was booked under, and no plan books more than ONE voice charge",
      [pr, cr].every((r) => r?.detail?.speech_plan?.voice_charges === 1 && (r?.detail?.speech_plan?.receipts ?? []).includes("video.did.render:elevenlabs")) && elRows.every((r) => ["did_personal_video", "slide_narrated_chapter"].includes(r.request_metadata?.avatar_path)),
      { plans: [pr?.detail?.speech_plan, cr?.detail?.speech_plan], el: elRows.map((r) => r.request_metadata?.avatar_path) })
    db = reset(avatarWorld({ uses: both }, false, pvcVersion))
    const s = await gen({ idempotencyKey: "qk:stock", voiceId: RACHEL, voiceUse: "presentation_clips" })
    const sr = receipts(db, "video.did.render")[0]
    check("Z15 POSITIVE (absent at base) · a STOCK voice on a chapter is spoken inside the render: zero ElevenLabs rows and a plan that says zero voice charges",
      s.r?.videoId === "tlk_1" && vendorRows(db, "elevenlabs").length === 0 && G.__QK.el === 0 && sr?.detail?.speech_plan?.voice_charges === 0 && sr?.detail?.avatar_path === "slide_narrated_chapter", { r: s.r, threw: s.threw, plan: sr?.detail?.speech_plan })

    // The FACE is judged for what it is used for.
    db = reset(avatarWorld({ uses: ["video_narration"] }, false, pvcVersion))
    const onlyPersonal = await gen({ idempotencyKey: "qk:face1", voiceUse: "presentation_clips" })
    check("QZ25 NEGATIVE · a face granted for personal videos ONLY is refused for a presentation chapter — 0 D-ID calls, 0 rows",
      onlyPersonal.r?.status === "error" && G.__QK.didPosts.length === 0 && (db.tables.vendor_usage_tracking ?? []).length === 0, { r: onlyPersonal.r, threw: onlyPersonal.threw, posts: G.__QK.didPosts.length })
    const okPersonal = await gen({ idempotencyKey: "qk:face1p" })
    check("QZ25 [control] · the same face IS used for the personal video its grant covers (the gate can say yes)", !!okPersonal.r?.videoId && okPersonal.r?.status !== "error" && G.__QK.didPosts.length === 1, okPersonal.r ?? okPersonal.threw)
    db = reset(avatarWorld({ uses: ["presentation_clips"] }, false, pvcVersion))
    const onlyChapters = await gen({ idempotencyKey: "qk:face2", voiceUse: "presentation_clips" })
    const notPersonal = await gen({ idempotencyKey: "qk:face2p" })
    check("QZ25 POSITIVE (red at base) · a face granted for presentation chapters ONLY renders a chapter, and is refused for a personal video",
      onlyChapters.r?.videoId === "tlk_1" && notPersonal.r?.status === "error" && G.__QK.didPosts.length === 1, { chapter: onlyChapters.r ?? onlyChapters.threw, personal: notPersonal.r })

    // Z16 — a revoked grant stops new renders.
    db = reset(avatarWorld({ uses: both, revoked: true }, false, pvcVersion))
    const rf1 = await gen({ idempotencyKey: "qk:rev1", voiceUse: "presentation_clips" })
    const rf2 = await gen({ idempotencyKey: "qk:rev2" })
    check("Z16 HOLDS · a WITHDRAWN face grant stops both the chapter and the personal video before any provider call (0 D-ID, 0 ElevenLabs, 0 rows)",
      rf1.r?.status === "error" && rf2.r?.status === "error" && G.__QK.didPosts.length === 0 && G.__QK.el === 0 && (db.tables.vendor_usage_tracking ?? []).length === 0, { rf1: rf1.r, rf2: rf2.r })
    db = reset(avatarWorld({ uses: both }, true, pvcVersion))
    const rv = await gen({ idempotencyKey: "qk:rev3", voiceUse: "presentation_clips" })
    check("Z16 HOLDS · a WITHDRAWN voice consent stops the chapter before any provider call", rv.r?.status === "error" && G.__QK.didPosts.length === 0 && (db.tables.vendor_usage_tracking ?? []).length === 0, rv.r ?? rv.threw)
  }

  // The live paths.
  if (!fn(live, "bookLiveAgentSpokenReply") || !fn(simli, "mintSimliSessionToken")) check("the live booking door and the backup-face mint load", false)
  else {
    const db = reset(avatarWorld({ uses: both }, false, pvcVersion))
    const turn = await drive(() => live.bookLiveAgentSpokenReply({ brokerageId: T1, text: "Thanks for asking — the market near you is steady this month.", voiceId: "clone-ada", idempotencyKey: "qk:turn-1", surface: "tenant" }))
    const lr = receipts(db, "voice.live_agent.speak")
    check("Z15 POSITIVE · a live D-ID turn spoken in the clone books ONE voice row, its receipt naming the live-agent path",
      turn.r?.booked === true && lr.length === 1 && lr[0].detail?.avatar_path === "live_avatar_did_agent" && vendorRows(db, "elevenlabs").length === 1, { turn: turn.r, receipt: lr[0]?.detail?.avatar_path })
    const backup = await drive(() => live.bookLiveAgentSpokenReply({ brokerageId: T1, text: "Thanks for asking — the market near you is steady this month.", voiceId: "clone-ada", idempotencyKey: "qk:turn-2", surface: "tenant", path: "live_avatar_simli" }))
    check("QZ25 NEGATIVE · a reply spoken on the BACKUP FACE is not booked again as a live D-ID turn (its voice is booked once, by the voice door)",
      backup.r?.booked === false && receipts(db, "voice.live_agent.speak").length === 1 && vendorRows(db, "elevenlabs").length === 1, { backup: backup.r, rows: vendorRows(db, "elevenlabs").length })
    const mint = await drive(() => simli.mintSimliSessionToken({ faceId: "face-qk", maxSessionLength: 1800, maxIdleTime: 180, brokerageId: T1 }))
    const sr = receipts(db, "video.simli_session.open")
    check("Z15 POSITIVE (absent at base) · the backup-face session leaves its own receipt naming the backup-face path, whose plan books the voice once, by the voice door",
      mint.r?.ok === true && G.__QK.simli === 1 && sr.length === 1 && sr[0].detail?.avatar_path === "live_avatar_simli" && (sr[0].detail?.speech_plan?.receipts ?? []).includes("voice.tts.synthesize:elevenlabs"), { mint: mint.r ?? mint.threw, detail: sr[0]?.detail })
    const paths = new Set([...(db.tables.agent_action_ledger ?? [])].map((r) => r.detail?.avatar_path).filter(Boolean))
    check(`Z15 POSITIVE · the live paths leave distinct receipts (${[...paths].join(", ")})`, paths.has("live_avatar_did_agent") && paths.has("live_avatar_simli"))
  }

  // ═══ Z15 PLAN-EXACT (wave 159 Dec 23, lane MD) — each booking door books EXACTLY the receipts lib/did/speech-route.ts
  // speechReceiptPlan names for its path and its own action (computed here independently of the door), and a refused door books
  // none. The checks above prove the plan is STAMPED; these hold the booked rows to it. Evidence tier: code-simulated.
  section("§D+ Z15 PLAN-EXACT · each avatar booking door books exactly its plan's receipts for its action; a refusal books none")
  {
    const sp = await load("lib/did/speech-route.ts")
    const bookedSince = (db: MemClient, n0: number): string[] => (db.tables.vendor_usage_tracking ?? []).slice(n0).map((r) => `${r.request_metadata?.action}:${r.vendor_name}`).sort()
    const planFor = (path: string, a: Record<string, unknown>, action: string): string[] =>
      (sp.speechReceiptPlan(path, a).receipts as Array<{ action: string; vendor: string }>).filter((r) => r.action === action).map((r) => `${r.action}:${r.vendor}`).sort()
    const same = (a: string[], b: string[]) => a.join("|") === b.join("|")
    const rows = (db: MemClient) => (db.tables.vendor_usage_tracking ?? []).length
    check("Z15 PLAN-EXACT POSITIVE CONTROL · the booked-set reader turns a vendor row into its action:vendor and the comparison tells two sets apart",
      bookedSince({ tables: { vendor_usage_tracking: [{ vendor_name: "did", request_metadata: { action: "video.did.render" } }] } } as unknown as MemClient, 0).join() === "video.did.render:did" && !same(["a:x"], ["a:x", "a:y"]))
    if (!fn(sp, "speechReceiptPlan") || !fn(did, "generateVideo") || !fn(live, "bookLiveAgentSpokenReply") || !fn(simli, "mintSimliSessionToken")) check("Z15 PLAN-EXACT the plan and the booking doors load", false)
    else {
      let db = reset(avatarWorld({ uses: both }, false, pvcVersion))
      let n0 = rows(db)
      const p = await gen({ idempotencyKey: "md:personal" })
      const pBooked = bookedSince(db, n0), pPlan = planFor("did_personal_video", { ownVoice: true }, "video.did.render")
      check("Z15 PLAN-EXACT POSITIVE · a PERSONAL video in the clone books exactly its plan (video.did.render on did AND on elevenlabs) — no more, no less",
        !!p.r?.videoId && pPlan.length === 2 && same(pBooked, pPlan), { booked: pBooked, plan: pPlan, threw: p.threw })
      n0 = rows(db)
      const c = await gen({ idempotencyKey: "md:chapter", voiceUse: "presentation_clips" })
      const cBooked = bookedSince(db, n0), cPlan = planFor("slide_narrated_chapter", { ownVoice: true, avatar: true }, "video.did.render")
      check("Z15 PLAN-EXACT POSITIVE · a PRESENTATION CHAPTER with the avatar books exactly its plan (the avatar carries the voice: one render, one voice row)",
        !!c.r?.videoId && cPlan.length === 2 && same(cBooked, cPlan), { booked: cBooked, plan: cPlan, threw: c.threw })
      db = reset(avatarWorld({ uses: both }, false, pvcVersion)); n0 = rows(db)
      const s = await gen({ idempotencyKey: "md:stock", voiceId: RACHEL, voiceUse: "presentation_clips" })
      const sBooked = bookedSince(db, n0), sPlan = planFor("slide_narrated_chapter", { ownVoice: false, avatar: true }, "video.did.render")
      check("Z15 PLAN-EXACT POSITIVE · a STOCK-voice chapter books exactly its plan — the render only, no voice row",
        !!s.r?.videoId && same(sBooked, sPlan) && same(sPlan, ["video.did.render:did"]), { booked: sBooked, plan: sPlan })
      db = reset(avatarWorld({ uses: both, revoked: true }, false, pvcVersion)); n0 = rows(db)
      const rf = await gen({ idempotencyKey: "md:refused", voiceUse: "presentation_clips" })
      check("Z15 PLAN-EXACT NEGATIVE · a REFUSED render (the face grant withdrawn) books NOTHING — not the render, not the voice",
        rf.r?.status === "error" && bookedSince(db, n0).length === 0, { booked: bookedSince(db, n0), r: rf.r })
      db = reset(avatarWorld({ uses: both }, false, pvcVersion)); n0 = rows(db)
      const t = await drive(() => live.bookLiveAgentSpokenReply({ brokerageId: T1, text: "The market near you is steady this month.", voiceId: "clone-ada", idempotencyKey: "md:turn", surface: "tenant" }))
      const tBooked = bookedSince(db, n0), tPlan = planFor("live_avatar_did_agent", { ownVoice: true }, "voice.live_agent.speak")
      check("Z15 PLAN-EXACT POSITIVE · a live D-ID turn in the clone books exactly its plan (voice.live_agent.speak on elevenlabs, once)",
        t.r?.booked === true && tPlan.length === 1 && same(tBooked, tPlan), { booked: tBooked, plan: tPlan })
      n0 = rows(db)
      const b = await drive(() => live.bookLiveAgentSpokenReply({ brokerageId: T1, text: "The market near you is steady this month.", voiceId: "clone-ada", idempotencyKey: "md:turn-backup", surface: "tenant", path: "live_avatar_simli" }))
      const bPlan = planFor("live_avatar_simli", { ownVoice: true }, "voice.live_agent.speak")
      check("Z15 PLAN-EXACT NEGATIVE · on the BACKUP FACE the live-agent door books exactly its plan for its action — nothing",
        b.r?.booked === false && bPlan.length === 0 && bookedSince(db, n0).length === 0, { booked: bookedSince(db, n0), plan: bPlan })
      n0 = rows(db)
      const m = await drive(() => simli.mintSimliSessionToken({ faceId: "face-md", maxSessionLength: 1800, maxIdleTime: 180, brokerageId: T1 }))
      const mBooked = bookedSince(db, n0), mPlan = planFor("live_avatar_simli", { ownVoice: true }, "video.simli_session.open")
      check("Z15 PLAN-EXACT POSITIVE · the backup-face SESSION door books exactly its plan for its action (video.simli_session.open on simli) — the voice is left to the voice door",
        m.r?.ok === true && mPlan.length === 1 && same(mBooked, mPlan), { booked: mBooked, plan: mPlan, r: m.r ?? m.threw })
    }
  }

  console.log(`\n${failed === 0 ? "WAVE159_QK_PASS" : "WAVE159_QK_FAIL"}`)
  if (failed) console.log(`failed: ${fails.join(" | ")}`)
  console.log(`${passed} passed, ${failed} failed`)
  console.log("BLIND SPOTS:")
  console.log("  · Everything is SIMULATED (in-memory database, counted provider seams); no D-ID, ElevenLabs or Simli call was made and no invoice was read.")
  console.log("  · The personal-video door in lib/providers/dispatch.ts (standalone narration then D-ID) stamps the same plan but is not driven here.")
  console.log("  · A live session's mid-call revocation (the next output boundary) is wave159-zb's driven proof; this guard proves the booking doors only.")
  console.log("  · The QR digital kit page (app/portal/listing-plan/[id]) is a server page and is not rendered here; its figure-free rule is wave159-y1a's.")
  console.log("  · A stock FACE for chapters is not offered (no licensed stock presenter is configured in the tree); a chapter with no granted twin and no live clone ships on-screen only.")
  console.log("  · The 9:16 reel is proven from the composition's metadata and a rendered still; no producer queues a vertical rendition of each chapter yet.")
}

main().catch((e) => { console.log(`WAVE159_QK_FAIL\nthrew: ${(e as Error)?.stack ?? e}\n${passed} passed, ${failed + 1} failed\nBLIND SPOTS: the guard did not finish.`); process.exit(1) }).then(() => process.exit(failed === 0 ? 0 : 1))
