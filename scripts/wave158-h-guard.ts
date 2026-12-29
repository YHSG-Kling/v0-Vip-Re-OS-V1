#!/usr/bin/env tsx
/**
 * scripts/wave158-h-guard.ts — wave 158, lane 158H. THE MEETING KIT THAT IS ABOUT THIS SELLER, THE OPTIONAL BOX KIT, THE STORED
 * MAILED LETTER, AND XARA AS A DORMANT OPTION — driven through lib/listing-presentation/meeting-kit.ts and read back from PDF bytes.
 *
 * Run:  NODE_OPTIONS=--max-old-space-size=4096 npx tsx --conditions=react-server scripts/wave158-h-guard.ts
 * Base: W158H_ROOT=<base tree> … (the same checks against the pre-lane tree; every section that needs a 158H door fails there).
 *
 * Acceptance cases: T58 (generic filler FAILS the threshold, grounded text passes), T21 (upgrades change the advice), T22 (the
 * booklet and the video chapters read the same facts), T18 ("License #" on every footer), T23 (box kit), T24 (Xara absent, PDFs
 * still render), T07 (the printed-kit half: seller upgrades with source in the kit). Plus: the consistency refusal, the
 * fair-housing negative (booklet, deck, box copy), the evidence task, the lead-paint rule, saddle-stitch page counts, no internal
 * words, cross-kit duplicates, and W157 #5 (the mailed letter is a stored artifact with a delivery record).
 *
 * SIMULATED: in-memory database and storage (scripts/in-memory-supabase.ts); every network request is counted and refused; no
 * provider key is set. Fixtures use FIXED dates (no clock-dependent windows): the appointment is 2027-03-15.
 */
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs"
import { join } from "node:path"
import { pathToFileURL } from "node:url"
import { registerHooks, createRequire } from "node:module"
import { stripComments, blankStrings } from "./strip-comments"
import { memSupabase, type MemClient } from "./in-memory-supabase"

const ROOT = process.env.W158H_ROOT || process.cwd()
let passed = 0, failed = 0
const fails: string[] = []
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; console.log(`  ✓ ${name}`) } else { failed++; fails.push(name); console.log(`  ✗ ${name}${detail !== undefined ? `\n      ${JSON.stringify(detail)?.slice(0, 900)}` : ""}`) }
}
const section = (s: string) => console.log(`\n═══ ${s} ═══`)
const raw = (f: string) => { const p = join(ROOT, f); return existsSync(p) ? readFileSync(p, "utf8") : "" }
const code = (f: string) => blankStrings(stripComments(raw(f)))
const codeKeepStrings = (f: string) => stripComments(raw(f))

process.env.NEXT_PUBLIC_APP_URL = "https://app.example.test"
const ORIGIN = "https://app.example.test"

// ── ids ──────────────────────────────────────────────────────────────────────────────────────────────────────────────────
const u = (p: string, n: number) => `${p}${String(n).padStart(7, "0")}-0000-4000-8000-000000001588`
const B1 = u("b", 1), U_A1 = u("a", 1), AG_A1 = u("e", 1), PRES1 = u("d", 1), RUN1 = u("c", 1), CMA1 = u("f", 1), C1 = u("1", 1), EV1 = u("2", 1), DOC1 = u("3", 1)

// ── seams (installed BEFORE any app module loads) ─────────────────────────────────────────────────────────────────────────
const G = globalThis as any
G.__H = { mem: null as MemClient | null, uploads: [] as Array<{ bucket: string; path: string; bytes: Uint8Array }>, net: [] as string[] }
const BY_SPEC: Record<string, string> = {
  "server-only": "export {}",
  "next/cache": "export function revalidatePath(){}; export function revalidateTag(){}; export function unstable_noStore(){}; export function unstable_cache(f){ return f }",
  "next/headers": "export async function headers(){ return new Map() }; export async function cookies(){ return { get(){}, getAll(){ return [] }, set(){}, delete(){} } }",
  "@/lib/supabase/server": "export async function createClient(){ return globalThis.__H.mem }; export async function createServerClient(){ return globalThis.__H.mem }",
  "@/lib/supabase/service": "export function createServiceClient(){ return globalThis.__H.mem }",
  "@/lib/ai/models": "export const generateTextRouted = async () => { globalThis.__H.net.push('ai'); return { text: '' } }; export const generateText = async () => { globalThis.__H.net.push('ai'); return { text: '' } }",
}
for (const k of Object.keys(process.env)) if (/RENTCAST|BATCHDATA|PERPLEXITY|IDX_?BROKER|DATAFINITI|ATTOM|OPENAI|ANTHROPIC|AI_GATEWAY|GOOGLE_MAPS|MAPBOX|XARA|LOB_/i.test(k)) delete process.env[k]
globalThis.fetch = (async (url: unknown) => { G.__H.net.push(`fetch:${String(url).slice(0, 60)}`); throw new Error("network refused by the proof") }) as typeof fetch
const dataUrl = (c: string) => `data:text/javascript,${encodeURIComponent(c)}`
function aliasPath(rel: string): string | null {
  for (const c of [rel, `${rel}.ts`, `${rel}.tsx`, `${rel}/index.ts`, `${rel}/index.tsx`]) { const p = join(ROOT, c); if (existsSync(p) && !statSync(p).isDirectory()) return p }
  return null
}
registerHooks({
  resolve(spec: string, ctx: any, next: any) {
    if (BY_SPEC[spec] !== undefined) return { url: dataUrl(BY_SPEC[spec]), shortCircuit: true }
    const aliased = spec.startsWith("@/") ? aliasPath(spec.slice(2)) : null
    return aliased ? { url: pathToFileURL(aliased).href, shortCircuit: true } : next(spec, ctx)
  },
})
const load = async (p: string): Promise<any> => { if (!existsSync(join(ROOT, p))) throw new Error(`${p} does not exist in ${ROOT} (absent at base)`); return import(pathToFileURL(join(ROOT, p)).href) }
// `T = any` (wave 158 integration): a module loaded by path is `any`, and without a default the type-checker infers `unknown`
// for whatever a call into it returns — every read of a result below was then a type error the runner (tsx) never reports.
// RE-ENTRANT (wave 159, lane 159D): `quiet` runs under Promise.all (four pages read at once below). Each call used to save
// whatever console it found and restore it on finish, so a call that started while another had already muted the console saved
// the MUTE — and when it finished last it restored the mute for the rest of the run: every later check and the final
// "N passed, M failed" line were silenced and the run exited 1 with no reason printed (measured when a net sheet grew one page
// and changed which read finished last). The real console is saved once, by the outermost call, and restored once.
let quietDepth = 0
let quietSaved: { w: typeof console.warn; e: typeof console.error; l: typeof console.log } | null = null
const quiet = async <T = any,>(fn: () => Promise<T>): Promise<T> => {
  if (quietDepth++ === 0) { quietSaved = { w: console.warn, e: console.error, l: console.log }; console.warn = () => {}; console.error = () => {}; console.log = () => {} }
  try { return await fn() } finally { if (--quietDepth === 0 && quietSaved) { console.warn = quietSaved.w; console.error = quietSaved.e; console.log = quietSaved.l; quietSaved = null } }
}
const need = (mod: any, ...names: string[]) => { for (const n of names) if (mod?.[n] === undefined) throw new Error(`${n} is not exported (absent at base)`) }

// ── PDF text reader (reads bytes; never composes them) ────────────────────────────────────────────────────────────────────
const req = createRequire(join(process.cwd(), "package.json"))
const pdfLib = req("pdf-lib")
async function pageTexts(bytes: Uint8Array): Promise<string[]> {
  const pdfParse = req("pdf-parse/lib/pdf-parse.js")
  const pages: string[] = []
  await quiet(() => pdfParse({ data: new Uint8Array(bytes) } as never, {
    pagerender: async (pd: any) => {
      const tc = await pd.getTextContent({ normalizeWhitespace: true, disableCombineTextItems: false })
      const lines = new Map<number, string[]>()
      for (const it of tc.items) { if (!String(it.str).trim()) continue; const k = Math.round(it.transform[5]); const l = lines.get(k) ?? []; l.push(it.str); lines.set(k, l) }
      const txt = [...lines.entries()].sort((a, b) => b[0] - a[0]).map(([, v]) => v.join(" ").replace(/\s+/g, " ").trim()).join("\n")
      pages.push(txt); return txt
    },
  }))
  return pages
}
const flat = (s: string) => s.replace(/\s+/g, " ")

// ── world (FIXED dates) ───────────────────────────────────────────────────────────────────────────────────────────────────
const APPT = "2027-03-15T19:00:00.000Z" // a Monday, 3 pm New York
const BUILT = "2027-03-01T15:00:00.000Z"
const NOW = new Date("2027-03-02T15:00:00.000Z")
const NY = "America/New_York"
const NET = (low = 410000, mid = 432500, high = 455000) => [
  { pricePoint: "conservative", listPrice: low, estimatedCommission: 0, estimatedClosingCosts: 5585, estimatedSellerProceeds: low - 5585, breakdown: { transferTax: 2870, titleFees: 1500, escrowFees: 800, miscFees: 415 } },
  { pricePoint: "target", listPrice: mid, estimatedCommission: 0, estimatedClosingCosts: 5828, estimatedSellerProceeds: mid - 5828, breakdown: { transferTax: 3028, titleFees: 1500, escrowFees: 800, miscFees: 500 } },
  { pricePoint: "aspirational", listPrice: high, estimatedCommission: 0, estimatedClosingCosts: 6070, estimatedSellerProceeds: high - 6070, breakdown: { transferTax: 3185, titleFees: 1500, escrowFees: 800, miscFees: 585 } },
]
const PLAN = { comingSoonStrategy: "Coming Soon for a week while photos are finished.", photographyPlan: "Professional photography and a floor plan.", digitalChannels: ["MLS", "Instagram"], printChannels: [], mlsHighlights: [], predictedDom: 24, recommendedTier: "essential" }
function deck(o: { yearBuilt: number; description: string; low?: number; mid?: number; high?: number }) {
  return [
    { title: "12 Oak Street, Pace, FL", layout: "title", content: { description: o.description, propertyFacts: { beds: 3, baths: 2, sqft: 1840, yearBuilt: o.yearBuilt }, enrichment: { source: "public_records", isEstimate: false, sourceNote: "County public record (cached)" } } },
    { title: "Estimated Value Range", layout: "value-range", content: { low: o.low ?? 410000, mid: o.mid ?? 432500, high: o.high ?? 455000, narrative: "Recent nearby sales support the range." } },
    { title: "Net to You at 3 Price Points", layout: "net-sheet", content: { rows: NET() } },
    { title: "Marketing Plan", layout: "marketing", content: PLAN },
  ]
}
const comp = (id: string, address: string, price: number, saleDate: string, extra: Record<string, unknown> = {}) => ({
  id, cma_id: CMA1, address, status: "closed", sale_price: price, list_price: null, adjusted_price: price + 4200, sale_date: saleDate, source_provider: "rentcast", bedrooms: 3, bathrooms: 2, square_feet: 1800, days_on_market: 21,
  adjustments: [{ type: "sqft", amount: 3200, rationale: "40 sq ft smaller than the subject" }, { type: "condition", amount: 1400, rationale: "kitchen not renovated" }], ...extra,
})
const ans = (value: unknown, at = "2027-02-27T14:00:00.000Z") => ({ value, said_by: "seller", said_by_user_id: null, door: "seller_self_booking", at })
type WorldOpts = { answers?: Record<string, unknown> | null; yearBuilt?: number; address?: string; description?: string; net?: unknown[]; forms?: string[]; deckLow?: number }
function world(o: WorldOpts = {}): MemClient {
  const uploads: Array<{ bucket: string; path: string; bytes: Uint8Array }> = []
  const address = o.address ?? "12 Oak Street, Pace, FL"
  const m = memSupabase({
    brokerages: [{ id: B1, name: "Harbor Realty", primary_color: "#1f4e79", license_number: "BK3001", license_state: "FL", is_demo: false, city: "Pace", state: "FL" }],
    users: [{ id: U_A1, brokerage_id: B1, user_type: "agent", status: "active", first_name: "Dana", last_name: "Reyes", email: "dana@harbor.test", phone: "555-0100", location_id: null, deleted_at: null, team_id: null, email_signature: null }],
    agents: [{ id: AG_A1, user_id: U_A1, brokerage_id: B1, team_id: null, is_active: true, public_slug: "dana-reyes", license_number: "SL0012345", license_state: "FL", bio: null, specializations: [], languages: [] }],
    agent_licenses: [{ agent_id: AG_A1, license_number: "SL0012345", license_state: "FL" }],
    organization_members: [],
    brand_voice_profile: [{ id: u("7", 1), brokerage_id: B1, agent_id: AG_A1, team_id: null, is_active: true, tagline: "Calm plans, clear numbers.", key_brand_messages: [], mission_statement: null, tone: "warm", formality_level: "medium", preferred_words: [], prohibited_words: [] }],
    workflow_runs: [{ id: RUN1, brokerage_id: B1, chain_key: "listing-appt-prep", contact_id: C1, listing_id: null, agent_user_id: U_A1, status: "completed", metadata: { appointment_date: APPT }, step_outputs: { generate_cma: { cmaId: CMA1 }, generate_presentation: { presentationId: PRES1 } } }],
    workflow_run_steps: [],
    listing_presentations: [{ id: PRES1, brokerage_id: B1, agent_user_id: U_A1, contact_id: C1, appointment_id: EV1, appointment_at: APPT, property_address: address, state: "FL",
      cma_low_value: 410000, cma_mid_value: 432500, cma_high_value: 455000, cma_confidence: 0.78, cma_narrative: "The adjusted closed sales support a range centred near the target.", net_sheet: o.net ?? NET(), marketing_plan: PLAN,
      slide_deck: deck({ yearBuilt: o.yearBuilt ?? 1998, description: o.description ?? "A three-bedroom home on a quiet street.", low: o.deckLow }), packet_document_id: DOC1, built_at: BUILT, created_at: BUILT, status: "ready" }],
    calendar_events: [{ id: EV1, brokerage_id: B1, start_at: APPT, timezone_name: NY, status: "confirmed", event_type: "listing_appointment" }],
    cma_reports: [{ id: CMA1, brokerage_id: B1, contact_id: C1, property_address: address, comparable_count: 3, created_at: "2027-02-28T12:00:00.000Z", expires_at: "2027-03-30T12:00:00.000Z", avm_baseline_value: null, avm_baseline_unavailable_reason: "no estimate returned", square_feet: 1840 }],
    cma_comparables: [comp(u("5", 1), "18 Oak Street", 421000, "2027-01-20"), comp(u("5", 2), "7 Birch Lane", 436000, "2026-12-15"), comp(u("5", 3), "22 Cedar Court", 445500, "2026-11-02")],
    documents: [{ id: DOC1, brokerage_id: B1, contact_id: C1, document_type: "listing_agreement", status: "needs_agent_input", state_code: "FL", metadata: { packet_type: "listing", required_forms: o.forms ?? ["Exclusive Right of Sale Listing Agreement", "Lead-Based Paint Disclosure (pre-1978 homes only)"] } }],
    contacts: [{ id: C1, contact_id: u("6", 1), brokerage_id: B1, first_name: "Jane", last_name: "Seller", agent_id: AG_A1 }],
    seller_intakes: o.answers === null ? [] : [{ id: u("4", 1), brokerage_id: B1, contact_id: C1, calendar_event_id: EV1, listing_id: null, agent_user_id: U_A1, status: "answered", opened_door: "seller_self_booking", answers: o.answers ?? {}, requests: [], deferred_at: null, created_at: "2027-02-27T13:00:00.000Z" }],
    social_media_accounts: [{ id: u("8", 1), brokerage_id: B1, user_id: U_A1, agent_id: AG_A1, platform: "instagram", account_name: "@danasells", is_active: true }],
    brokerage_settings: [{ brokerage_id: B1, idx_api_key: null, settings: {} }],
    property_upgrades: [], generated_documents: [], qr_codes: [], agent_action_ledger: [], notifications: [], tasks: [], lead_magnet_promises: [], team_members: [], user_role_assignments: [],
    locations: [], teams: [], transaction_coordinators: [], older_persons_verifications: [], brokerage_brand_settings: [], ai_identity_profiles: [], farm_territories: [], distribution_finals: [],
  }, { uuidIds: true })
  ;(m as any).storage = { from: (bucket: string) => ({
    upload: async (path: string, bytes: Uint8Array) => { (m as any).__uploads.push({ bucket, path, bytes: new Uint8Array(bytes) }); return { data: { path }, error: null } },
    remove: async () => ({ data: [], error: null }),
    getPublicUrl: (p: string) => ({ data: { publicUrl: `https://public.example.test/${bucket}/${p}` } }),
    createSignedUrl: async (p: string) => ({ data: { signedUrl: `https://signed.example.test/${bucket}/${p}?t=1` }, error: null }),
  }) }
  ;(m as any).__uploads = uploads
  G.__H.mem = m
  return m
}
const KINDS: Record<string, string> = { presentation_deck: "presentation_deck", cma_report: "seller_cma_report", net_sheet: "seller_net_sheet", marketing_plan: "listing_marketing_plan", listing_intake: "listing_intake_packet", leave_behind_booklet: "leave_behind_booklet" }
const storedBytes = (m: MemClient, ref: string): Uint8Array | null => {
  const mm = /^docref:\/\/([^/]+)\/(.+)$/.exec(ref); if (!mm) return null
  const path = decodeURIComponent(mm[2])
  return ((m as any).__uploads as Array<{ bucket: string; path: string; bytes: Uint8Array }>).find((x) => x.bucket === mm[1] && (x.path === mm[2] || x.path === path))?.bytes ?? null
}
const docOf = (m: MemClient, piece: string) => (m.tables.generated_documents ?? []).filter((r) => r.document_type === KINDS[piece] && r.metadata?.source_id === PRES1 && !r.metadata?.artifact?.superseded_by).slice(-1)[0] ?? null
async function piecePages(m: MemClient, piece: string): Promise<string[]> { const d = docOf(m, piece); const b = d ? storedBytes(m, String(d.blob_url)) : null; return b ? pageTexts(b) : [] }
async function assemble(kit: any, m: MemClient, pieces?: string[]) {
  return quiet(() => kit.assembleMeetingKit({ brokerageId: B1, actorUserId: U_A1, actorUserType: "agent", runId: RUN1, ...(pieces ? { pieces } : {}) }, { client: m, now: NOW, origin: ORIGIN }))
}

// The rich seller (upgrades named) and the no-upgrades seller — the SAME home, different answers.
const RICH = {
  sale_goals: ans("Be settled near my daughter in Tampa before August"), preferred_timing: ans("3-6_months"), next_home_secured: ans("not_yet"),
  home_strengths: ans("the screened back porch"), biggest_worry: ans("showings with our two dogs"), roof_year: ans(2021),
  upgrades: ans([{ what: "New roof", when: "2021-06", cost: 14000, proof: ["invoice.pdf"] }, { what: "Kitchen remodel", when: "2023-03", cost: 31000, proof: [] }]),
}
const NONE = { sale_goals: ans("Sell without a long wait"), preferred_timing: ans("1-3_months"), next_home_secured: ans("yes"), home_strengths: ans("the big fenced yard"), biggest_worry: ans("what needs fixing first"), roof_year: ans(2004), hvac_year: ans(2009), repairs_needed: ans("a cracked hall tile"), upgrades: ans([]) }
// A seller statement naming protected classes (religion, familial status). Stored as said; never repeated in our copy.
const FH_STATEMENT = "We'd love a nice Christian family with no kids to buy it"
const FH = { ...RICH, sale_goals: ans(FH_STATEMENT), home_strengths: ans("Perfect for a young couple, no children please") }

// The W157 booklet text (lib/listing-presentation/meeting-kit.ts before this lane: HOME_PREP_TIPS, PREP_TIMELINE, the value
// proposition, the introduction and the closing) — kept here ONLY as the gate's negative fixture.
const W157_BOOKLET = [
  "Walk the home the way a buyer will: from the curb, through the front door, room by room. Note the first three things you would fix if you were buying it.",
  "Clear counters, closets and corners. Buyers open doors — half-empty closets read as storage to spare.",
  "Fix what a buyer can see and an inspector will write up: dripping taps, loose handles, burnt-out bulbs, sticking doors.",
  "Let in light. Clean windows, open blinds and match bulb colours room to room.",
  "Gather the paperwork early: utility averages, HOA documents, warranties and receipts for work you have done.",
  "Plan for pets and valuables during showings, and keep one easy routine for leaving the home show-ready.",
  "Two weeks before photos: declutter, book any small repairs, and collect your paperwork.",
  "One week before: deep clean, touch up paint, tidy the yard and entry.",
  "Photo day: lights on, blinds open, cars out of the driveway, personal items put away.",
  "Launch week: keep the home show-ready; we confirm every showing with you first.",
  "Under contract: we track every deadline in the contract and tell you what comes next.",
  "Selling a home is a project with a deadline. Dana Reyes keeps it on schedule: one plan, clear steps, and a call before anything is decided for you.",
  "Thank you for meeting with Dana Reyes. This booklet is yours to keep: what to expect, how to get the home ready, and how it will be marketed.",
  "Questions after the meeting? Dana Reyes is a call or an email away.",
  "Calm plans, clear numbers.",
  "Every step is explained before it happens.",
]

// ═══ §T58 — the threshold in code ════════════════════════════════════════════════════════════════════════════════════════
async function sectionT58() {
  section("T58 · the personalisation threshold — generic filler FAILS (our own W157 booklet text), grounded text passes")
  const kit = await load("lib/listing-presentation/meeting-kit.ts")
  need(kit, "evaluatePersonalisation", "kitFillerMatches", "kitFactsOf", "KIT_THRESHOLD", "KIT_PERSONALISATION_ARBITER")
  // The W157 booklet, as the composer would present it (unbound lines — it cited no fact of the seller).
  const facts = [
    { id: "intake:sale_goals", source: "seller_intake", value: "be settled before school starts in August", sourceLabel: "told by the seller, when booking online, November 28, 2026", recordedAt: "2026-11-28" },
    { id: "upgrade:0", source: "seller_intake", value: "kitchen remodel", sourceLabel: "the seller, when booking online, November 28, 2026; not independently verified", recordedAt: "2023-03" },
    { id: "record:summary", source: "public_record", value: "3 bedrooms, 2 baths and 1,980 sq ft", sourceLabel: "Wrenfield County property record", recordedAt: null },
    { id: "intake:home_strengths", source: "seller_intake", value: "the screened pool", sourceLabel: "told by the seller", recordedAt: null },
    { id: "channel:instagram", source: "connected_channel_registry", value: "Instagram", sourceLabel: "connected", recordedAt: null },
    { id: "intake:next_home_secured", source: "seller_intake", value: "Your next home is not yet secured", sourceLabel: "told by the seller", recordedAt: null },
    { id: "appointment", source: "appointment", value: "December 10", sourceLabel: "your booked meeting", recordedAt: null },
    { id: "net:missing", source: "net_sheet", value: "the mortgage payoff estimate", sourceLabel: "inputs your estimate does not have yet", recordedAt: null },
  ]
  const generic = W157_BOOKLET.map((text) => ({ text, kind: "general", factIds: [] as string[] }))
  const v0 = kit.evaluatePersonalisation(generic, facts)
  check(`T58 NEG · the W157 booklet's ${W157_BOOKLET.length} sentences FAIL the threshold — every one is refused, 0 facts, 0 recommendations, no next step`, !v0.met && v0.refused.length === W157_BOOKLET.length && v0.facts === 0 && v0.recommendations === 0 && v0.nextSteps === 0, { refused: v0.refused.length, missing: v0.missing })
  // Even dressed up as recommendations bound to a fact, the tips cite no printed value of THIS seller → still refused.
  const dressed = W157_BOOKLET.slice(0, 6).map((text) => ({ text, kind: "atr", factIds: ["intake:home_strengths"] }))
  const v1 = kit.evaluatePersonalisation(dressed, facts)
  check("T58 NEG · the six W157 prep tips claimed as recommendations (bound to a fact they do not print) are still refused by the swap test", v1.recommendations === 0 && v1.refused.length === 6, v1.refused.map((r: any) => r.reason))
  const fill = W157_BOOKLET.filter((s) => { const x = kit.kitFillerMatches(s); return x.always.length + x.conditional.length > 0 })
  check(`T58 · the filler detector itself recognises the W157 shapes (${fill.length}/${W157_BOOKLET.length} lines match a digest or W157 pattern; the rest fail the swap test)`, fill.length >= 8, W157_BOOKLET.filter((s) => !fill.includes(s)))
  // The digest's §5.3 negatives — each refused.
  const negatives = ["Selling a home is one of the biggest decisions you'll ever make.", "Our proven system gets homes sold fast and for top dollar.", "Your home's beautiful finishes will attract buyers.", "Homes in your neighbourhood are in high demand.", "Wrenfield is a great place for families with excellent schools.", "We have buyers waiting for a home like yours.", "Declutter, deep clean and let in the light.", "Contact us anytime with questions!"]
  const vn = kit.evaluatePersonalisation(negatives.map((text) => ({ text, kind: "ssf", factIds: ["record:summary"] })), facts)
  check("T58 NEG · the digest's §5.3 negatives are all refused even when claimed as facts", vn.refused.length === negatives.length && vn.facts === 0, vn.kept.map((k: any) => k.text))
  const recWithDollar = kit.evaluatePersonalisation([{ text: "Because you did the kitchen remodel, price it $25,000 higher.", kind: "atr", factIds: ["upgrade:0"] }], facts)
  check("T58 NEG · a recommendation carrying a dollar value-add for an upgrade is refused", recWithDollar.recommendations === 0 && /dollar/.test(recWithDollar.refused[0]?.reason ?? ""), recWithDollar.refused)
  // The digest's §5.2 positives (adapted to the fact ids) — they pass and meet the threshold.
  const good = [
    { text: "You told Jordan on November 28 that you want to be settled before school starts in August — so this plan works back from a late-July closing.", kind: "ssf", factIds: ["intake:sale_goals"] },
    { text: "Your kitchen remodel was completed in March 2023, as you told us at booking.", kind: "ssf", factIds: ["upgrade:0"] },
    { text: "The Wrenfield County property record lists 3 bedrooms, 2 baths and 1,980 sq ft.", kind: "ssf", factIds: ["record:summary"] },
    { text: "Because you named the screened pool as the home's strength, the hero photo and the first Instagram post feature it — posts go out only after you approve them.", kind: "atr", factIds: ["intake:home_strengths", "channel:instagram"] },
    { text: "Your next home is not yet secured, so we will review a sale-contingent timeline at the meeting on December 10.", kind: "atr", factIds: ["intake:next_home_secured", "appointment"] },
    { text: "Next step: on December 8, send the mortgage payoff estimate so your three net scenarios show real numbers before we meet on December 10.", kind: "pns", factIds: ["net:missing", "appointment"] },
  ]
  const vg = kit.evaluatePersonalisation(good, facts)
  check(`T58 · the digest's grounded sentences pass: ≥${kit.KIT_THRESHOLD.facts} sourced facts, ≥${kit.KIT_THRESHOLD.recommendations} recommendations with distinct bases, exactly ${kit.KIT_THRESHOLD.nextSteps} dated next step → threshold MET`, vg.met && vg.facts >= 3 && vg.recommendations >= 2 && vg.nextSteps === 1 && vg.refused.length === 0, { met: vg.met, refused: vg.refused, missing: vg.missing })
  check("T58 · the verdict names its decision owner (the registered manager listing_concierge) and the rule version", vg.arbiter === "listing_concierge" && /158H/.test(vg.rule))
  // Swap test: the same sentence with ANOTHER seller's identical value does not count as specific.
  const swapped = kit.evaluatePersonalisation([good[2]], facts, { otherSeller: facts })
  check("T58 · SWAP TEST: a sentence that would be just as true with another seller's facts does not count", swapped.facts === 0 && swapped.refused.length === 1, swapped.refused)
  // Exactly one next step; an undated one is refused.
  const two = kit.evaluatePersonalisation([good[5], { ...good[5], text: good[5].text.replace("December 8", "December 9") }], facts)
  check("T58 · exactly ONE next step per document: a second one is refused", two.nextSteps === 1 && two.refused.some((r: any) => /second next step/.test(r.reason)))
  const undated = kit.evaluatePersonalisation([{ text: "Next step: send the mortgage payoff estimate before we meet.", kind: "pns", factIds: ["net:missing"] }], facts)
  check("T58 NEG · a next step with no date from the seller's timeline is refused", undated.nextSteps === 0 && /no date/.test(undated.refused[0]?.reason ?? ""))
  // Cross-kit duplicate detection (shape 45) and in-document repeats (46).
  const prior = new Set([kit.kitSentenceDigest(good[2].text)])
  const dup = kit.evaluatePersonalisation([good[2], good[0], good[0]], facts, { priorDigests: prior })
  check("T58 · CROSS-KIT DUPLICATE: a sentence already printed in another seller's kit is refused, and a repeat inside the document is refused", dup.refused.some((r: any) => /another seller's kit/.test(r.reason)) && dup.refused.some((r: any) => /repeated in this document/.test(r.reason)), dup.refused)
}

// ═══ the kit, assembled (shared by several sections) ═════════════════════════════════════════════════════════════════════
const PIECES = ["presentation_deck", "cma_report", "net_sheet", "marketing_plan", "listing_intake", "leave_behind_booklet"]
async function sectionKit() {
  section("KIT · assembled for a seller who answered (rich) and one who has not (thin) — the threshold, the honest short booklet, the evidence task")
  const kit = await load("lib/listing-presentation/meeting-kit.ts")
  // The `tasks.source` the kit stores on its one evidence-request task. Stated here as the stored VALUE (the fixture store is
  // read the way the database would be), so the product keeps the constant private — nothing outside the kit files tasks under it.
  const KIT_TASK_SOURCE = "meeting_kit_evidence_request"
  // THIN — no intake answers at all.
  const m = world({ answers: null })
  const r = await assemble(kit, m)
  check("THIN · every piece still renders (the kit is shorter, never refused for lack of personal facts)", r.ok && PIECES.every((p) => r.pieces.find((x: any) => x.piece === p)?.ok), r.ok ? r.pieces.map((x: any) => [x.piece, x.state, x.reason]) : r)
  const bk = docOf(m, "leave_behind_booklet")
  const pz = bk?.metadata?.artifact?.detail?.personalisation
  check("THIN · the booklet's record carries the verdict: threshold NOT met, with what is missing in plain words, decided by listing_concierge", !!pz && pz.met === false && pz.missing.length > 0 && pz.arbiter === "listing_concierge", pz)
  const tp = await piecePages(m, "leave_behind_booklet")
  const tt = flat(tp.join("\n"))
  // WAVE 159 (Y1A, owner addendum 2026-12-09 §1C "intake is a bonus"): the thin booklet is no longer SHORTENED ("Still to come — this
  // booklet is shorter than it will be"); what is missing is a MARKED discussion item and nothing is filled in to make up for it.
  check("THIN · the booklet says honestly what is still to discuss (marked, nothing filled in) — and prints NONE of the W157 generic chapters", /Questions for our meeting/.test(tt) && /To discuss at our meeting:/.test(tt) && /nothing has been filled in to make up for them/.test(tt) && !/shorter than it will be/.test(tt) && W157_BOOKLET.every((s) => !tt.includes(s.slice(0, 40))), tt.slice(0, 600))
  const tasks = (m.tables.tasks ?? []).filter((t) => t.source === KIT_TASK_SOURCE)
  check("THIN · ONE evidence-request task for the agent names the missing inputs (the seller's goal, timing, updates)", tasks.length === 1 && tasks[0].assigned_to_agent_id === AG_A1 && tasks[0].brokerage_id === B1 && /goal or biggest worry/.test(tasks[0].description) && /updates the seller has made/.test(tasks[0].description) && tasks[0].status === "pending", tasks)
  check("THIN · the record names the task it opened", pz?.evidence_task?.action === "created" && pz.evidence_task.taskId === tasks[0]?.id, pz?.evidence_task)
  await assemble(kit, m, ["leave_behind_booklet"])
  check("THIN · a second assembly does NOT open a second task (one open task per presentation)", (m.tables.tasks ?? []).filter((t) => t.source === KIT_TASK_SOURCE).length === 1)
  // The seller answers → the next assembly meets the threshold and closes the task.
  m.tables.seller_intakes.push({ id: u("4", 9), brokerage_id: B1, contact_id: C1, calendar_event_id: EV1, listing_id: null, agent_user_id: U_A1, status: "answered", opened_door: "seller_self_booking", answers: RICH, requests: [], deferred_at: null })
  const r2 = await assemble(kit, m, ["leave_behind_booklet"])
  const pz2 = docOf(m, "leave_behind_booklet")?.metadata?.artifact?.detail?.personalisation
  const t2 = (m.tables.tasks ?? []).find((t) => t.source === KIT_TASK_SOURCE)
  check("RICH · once the seller answers, the booklet MEETS the threshold (≥3 facts, ≥2 recommendations, 1 next step) and the evidence task is closed", r2.ok && pz2?.met === true && pz2.facts >= 3 && pz2.recommendations >= 2 && pz2.next_steps === 1 && t2?.status === "completed", { pz2, task: t2?.status })
}

// ═══ T21 / T07 / T22 — the seller's answers drive the advice, with source, from one read ═══════════════════════════════════
async function sectionAnswers() {
  section("T21 · T07 (kit half) · T22 — the seller's updates change the advice, are printed with their source, and the booklet reads what the chapters read")
  const kit = await load("lib/listing-presentation/meeting-kit.ts")
  const su = await load("lib/cma/seller-upgrades.ts")
  need(kit, "kitFactsOf")
  const mR = world({ answers: RICH }); const rR = await assemble(kit, mR)
  const mN = world({ answers: NONE }); const rN = await assemble(kit, mN)
  check("both kits assemble every piece", rR.ok && rN.ok && [rR, rN].every((r: any) => PIECES.every((p) => r.pieces.find((x: any) => x.piece === p)?.ok)), [rR, rN].map((r: any) => r.ok ? r.pieces.filter((x: any) => !x.ok).map((x: any) => [x.piece, x.reason]) : r))
  const bR = flat((await piecePages(mR, "leave_behind_booklet")).join("\n")), bN = flat((await piecePages(mN, "leave_behind_booklet")).join("\n"))
  const prepOf = (b: string) => { const i = b.lastIndexOf("Your prep plan, from your answers"); return b.slice(i, b.indexOf("Your market in numbers", i)) }
  check("T21 · the SAME home, two sellers: the prep plans differ (paperwork for the roof and kitchen vs. a roof inspection and fix-or-disclose)", /paperwork for your new roof/i.test(prepOf(bR)) && /kitchen remodel/i.test(prepOf(bR)) && /roof inspection/i.test(prepOf(bN)) && /fix or disclose/i.test(prepOf(bN)) && prepOf(bR) !== prepOf(bN), { rich: prepOf(bR).slice(0, 400), none: prepOf(bN).slice(0, 400) })
  check("T21 · no dollar figure anywhere in either booklet (no value-add claim for an update; no price without the opt-in)", !/\$\s?\d/.test(bR) && !/\$\s?\d/.test(bN))
  const iR = flat((await piecePages(mR, "listing_intake")).join("\n"))
  check("T07 · the printed intake lists the seller's updates from the ONE store, with who said it, which door and a written date — never 'None recorded yet'", /New roof/.test(iR) && /Kitchen remodel/.test(iR) && /the seller, when booking online, February 27, 2027/.test(iR) && !/None recorded yet/.test(iR) && !/2027-02-27/.test(iR), iR.slice(iR.indexOf("Property updates"), iR.indexOf("Property updates") + 400))
  check("T07 · the booklet's home story names each update with its year, as seller-stated, with no dollar value", /New roof, June 2021/.test(bR) && /Kitchen remodel, March 2023/.test(bR) && /no dollar value assigned/.test(bR), bR.slice(bR.indexOf("Your home's story"), bR.indexOf("Your home's story") + 500))
  const mpR = flat((await piecePages(mR, "marketing_plan")).join("\n"))
  check("T07 · the marketing plan maps this home's features to where buyers will see them (the porch the seller loves, each update in words)", /Your home's features, and where buyers will see them/.test(mpR) && /screened back porch/.test(mpR) && /New roof: described in the listing remarks/.test(mpR), mpR.slice(0, 900))
  const cR = flat((await piecePages(mR, "cma_report")).join("\n"))
  check("T21 · the CMA prints the stored condition adjustment in WORDS — 'not assigned a dollar value (no appraiser-supported evidence)' — never '+$1,400'", /condition: not assigned a dollar value \(no appraiser-supported evidence\)/.test(cR) && !/condition \+\$1,400/.test(cR), cR.slice(cR.indexOf("Each comparable"), cR.indexOf("Each comparable") + 400))
  check("T21 · bedrooms and time of sale are adjusted or said NOT adjusted; the range's low end below every adjusted comp is said", /time of sale: not adjusted/.test(cR) && /sits below the lowest adjusted comparable/.test(cR))
  // T22 — the booklet's personal lines are exactly 158E's sellerChapterFacts of the same answers (the chapters' reader).
  const facts = await su.readSellerIntakeFacts({ brokerageId: B1, contactId: C1 }, mR as never)
  const ch = su.sellerChapterFacts(facts)
  check("T22 · the booklet prints the SAME facts the video chapters read (sellerChapterFacts of the one read): strengths, worry and goal, verbatim", !!ch.strengths && !!ch.worry && !!ch.goal && bR.includes(ch.strengths) && bR.includes(ch.worry) && bR.includes(ch.goal), ch)
  const src = code("lib/listing-presentation/meeting-kit.ts")
  check("T22 · the kit reads the intake ONLY through 158E's readers — it calls readSellerIntakeFacts / sellerChapterFacts / sellerPrepRecommendations and queries neither seller_intakes nor property_upgrades itself", /readSellerIntakeFacts\s*\(/.test(src) && /sellerChapterFacts\s*\(/.test(src) && /sellerPrepRecommendations\s*\(/.test(src) && !/\.from\(\s*["'`]?(seller_intakes|property_upgrades)/.test(codeKeepStrings("lib/listing-presentation/meeting-kit.ts")))
  check("T22 control · the same source check sees a direct read when one is present", /\.from\(\s*["'`]?(seller_intakes|property_upgrades)/.test(`svc.from("property_upgrades").select("*")`))
  // Page 2 of every seller document is "What you told us".
  const p2 = await Promise.all(["cma_report", "net_sheet", "marketing_plan", "listing_intake"].map(async (p) => [p, ((await piecePages(mR, p))[1] ?? "").split("\n")[0]]))
  check("idea 2 · 'What you told us' is page 2 of the CMA, the net sheet, the marketing plan and the intake", p2.every(([, t]) => /^What you told us/.test(String(t))), p2)
  const bp = await piecePages(mR, "leave_behind_booklet")
  check("idea 2 · the booklet's first chapter is 'What you told us', each answer with who told us, which door and when", /CHAPTER 1\s*What you told us/.test(flat(bp.join("\n"))) && /told by the seller, when booking online, February 27, 2027/.test(bR))
  check("print · the booklet's page count is a multiple of 4 for saddle stitch (rich and no-upgrades sellers, and the thin kit above)", bp.length > 0 && bp.length % 4 === 0 && (await piecePages(mN, "leave_behind_booklet")).length % 4 === 0, { rich: bp.length })
  check("print · the brand tagline that is itself a filler shape ('Calm plans, clear numbers.') is not printed on the cover", !bR.includes("Calm plans"))
}

// ═══ T18 — License on every footer ═══════════════════════════════════════════════════════════════════════════════════════
async function sectionT18() {
  section("T18 · the correct legal label — 'License #' spelled out on every footer of every piece")
  const kit = await load("lib/listing-presentation/meeting-kit.ts")
  need(kit, "kitLicenseLine")
  const cases: Array<[string, string]> = [["Lic #SL0012345 (FL)", "License #SL0012345 (FL)"], ["Lic. # SL1", "License #SL1"], ["Licence #SL2", "License #SL2"], ["Brokerage License #BK3001 (FL)", "Brokerage License #BK3001 (FL)"]]
  check("T18 · kitLicenseLine spells every variant 'License #' and leaves the number untouched", cases.every(([i, o]) => kit.kitLicenseLine(i) === o), cases.map(([i]) => kit.kitLicenseLine(i)))
  const prod = codeKeepStrings("lib/documents/client-document-producer.ts")
  check("T18 · the brand producer writes 'License #' and no 'Lic #' (comment-stripped source)", /License #\$\{/.test(prod) && !/Lic #/.test(prod))
  check("T18 control · the same check sees an abbreviation when present", /Lic #/.test("licenseLine = `Lic #${n}`"))
  const m = world({ answers: RICH }); await assemble(kit, m)
  const bad: string[] = []
  for (const p of PIECES) {
    const pages = await piecePages(m, p)
    if (!pages.length) { bad.push(`${p}: not rendered`); continue }
    pages.forEach((t, i) => { const f = flat(t); if (!(p === "leave_behind_booklet" && i === 0) && !f.includes("License #SL0012345 (FL)")) bad.push(`${p} p${i + 1}`); if (/\bLic #|\bLicence\b/.test(f)) bad.push(`${p} p${i + 1}: abbreviation`) })
  }
  check("T18 · every page of the deck, CMA, net sheet, marketing plan, intake and booklet carries 'License #SL0012345 (FL)' and none says 'Lic #' or 'Licence'", bad.length === 0, bad.slice(0, 12))
}

// ═══ consistency — refused BEFORE any render, naming the field ══════════════════════════════════════════════════════════
async function sectionConsistency() {
  section("ONE FACT SNAPSHOT · the consistency check refuses a kit that would contradict itself, naming the field")
  const kit = await load("lib/listing-presentation/meeting-kit.ts")
  const m1 = world({ answers: RICH, net: NET(397900, 432500, 467100) })
  const r1 = await assemble(kit, m1)
  check("NEG · net-sheet prices that are not the CMA's range (target × 0.92 / × 1.08) → every piece REFUSED naming net_sheet.list_prices, nothing stored", r1.ok && r1.pieces.length === 6 && r1.pieces.every((x: any) => !x.ok && x.state === "refused" && x.missing.includes("net_sheet.list_prices")) && (m1.tables.generated_documents ?? []).length === 0, r1.ok ? r1.pieces[0] : r1)
  const m2 = world({ answers: RICH, address: "12 Oak Street Unit 4B, Pace, FL", description: "A single-family home on a half-acre lot." })
  const r2 = await assemble(kit, m2)
  check("NEG · 'Unit 4B' in the address beside 'single-family home on a half-acre lot' → refused naming subject.identity", r2.ok && r2.pieces.every((x: any) => !x.ok && x.missing.includes("subject.identity")), r2.ok ? r2.pieces[0]?.reason : r2)
  const m3 = world({ answers: RICH, deckLow: 400000 })
  const r3 = await assemble(kit, m3)
  check("NEG · a stored deck range that differs from the CMA → refused naming slide_deck.value_range", r3.ok && r3.pieces.every((x: any) => !x.ok && x.missing.includes("slide_deck.value_range")))
  const m4 = world({ answers: RICH })
  const r4 = await assemble(kit, m4)
  check("control · the same kit with ONE price set prints every piece", r4.ok && r4.pieces.every((x: any) => x.ok), r4.ok ? r4.pieces.filter((x: any) => !x.ok).map((x: any) => x.reason) : r4)
  const rec = docOf(m4, "leave_behind_booklet")?.metadata?.artifact?.detail?.consistency
  check("the booklet's record says which fields were checked", rec?.ok === true && Array.isArray(rec.checked) && rec.checked.includes("net_sheet.list_prices") && rec.checked.includes("subject.identity"), rec)
  const n = flat((await piecePages(m4, "net_sheet")).join("\n"))
  check("NET · ONE line-by-line page for all three options; payoff and prorations printed as 'not on file' lines inside it; the missing inputs are its next step", /Line by line — all three options/.test(n) && /Mortgage payoff: not on file/.test(n) && /prorations: not on file/.test(n) && /Fill these in to see your real number/.test(n) && (n.match(/Line by line/g) ?? []).length === 1, n.slice(n.indexOf("Line by line"), n.indexOf("Line by line") + 700))
  check("NET · no commission figure is printed when none is on file (158F's null is never $0)", !/-\$0(?![\d,.])/.test(n) && /Commission: not on file/.test(n))
}

// ═══ regulatory insert + internal words ════════════════════════════════════════════════════════════════════════════════
async function sectionPrint() {
  section("PRINT · a regulatory insert only where it applies; no internal words reach the homeowner")
  const kit = await load("lib/listing-presentation/meeting-kit.ts")
  const m = world({ answers: RICH, yearBuilt: 2004 }); await assemble(kit, m, ["presentation_deck", "listing_intake", "cma_report", "net_sheet", "leave_behind_booklet"])
  const it = flat((await piecePages(m, "listing_intake")).join("\n"))
  check("LBP · a 2004 home's intake does NOT list the lead-based paint disclosure (pre-1978 only)", it.length > 0 && !/Lead-Based Paint/i.test(it), it.slice(0, 300))
  const m2 = world({ answers: RICH, yearBuilt: 1965 }); await assemble(kit, m2, ["listing_intake"])
  const it2 = flat((await piecePages(m2, "listing_intake")).join("\n"))
  check("LBP control · a 1965 home's intake DOES list it", /Lead-Based Paint/i.test(it2))
  // The intake and the deck are scanned too: without them this check passed while the intake printed "(cached)" and "status:
  // needs agent input" and the deck printed "(cached)" and "Model confidence: 78%" (seen on the contact sheets, 2026-12-03).
  const all = flat([...(await piecePages(m, "presentation_deck")), ...(await piecePages(m, "cma_report")), ...(await piecePages(m, "net_sheet")), ...(await piecePages(m, "leave_behind_booklet")), ...(await piecePages(m, "listing_intake"))].join("\n"))
  const internal = ["(cached)", "as recorded", "needs_agent_input", "needs agent input", "Closed comparables printed", "adds no figure", "Model confidence", "lib/"].filter((w) => all.includes(w))
  check("WORDS · none of '(cached)', 'as recorded', 'needs agent input', 'Closed comparables printed', 'adds no figure', 'Model confidence' or a code path is printed", internal.length === 0, internal)
  check("WORDS control · the same finder sees '(cached)' in the stored source note it was given, and the scan holds all five documents (deck, CMA, net sheet, booklet, intake)", "County public record (cached)".includes("(cached)") && ["presentation_deck", "cma_report", "net_sheet", "leave_behind_booklet", "listing_intake"].every((p) => !!docOf(m, p)) && /Seller questionnaire/.test(all) && /County public record/.test(all))
  // WAVE 159 (Y1A, owner §1A): the booklet's code opens the seller's access-controlled digital plan (the box pieces' one address).
  check("QR · the booklet's code caption says what happens on scan and which meeting it is registered to", /Scan to open your home's plan online — this code is registered to your meeting on March 15, 2027/.test(all))
}

// ═══ fair-housing negative ═════════════════════════════════════════════════════════════════════════════════════════════
async function sectionFairHousing() {
  section("FAIR HOUSING · a seller statement naming a protected class is never repeated — not in the booklet, the deck or the box-kit copy")
  const kit = await load("lib/listing-presentation/meeting-kit.ts")
  const fh = await load("lib/compliance-rules/fair-housing-patterns.ts")
  const pp = await load("lib/listing-presentation/presell-policy.ts")
  check("control · the one fair-housing screen flags the seller's statement (so the negative below is meaningful)", fh.detectFairHousingViolations(FH_STATEMENT).length > 0)
  const m = world({ answers: FH }); const r = await assemble(kit, m)
  const book = flat((await piecePages(m, "leave_behind_booklet")).join("\n"))
  const deckT = flat((await piecePages(m, "presentation_deck")).join("\n"))
  const others = flat([...(await piecePages(m, "cma_report")), ...(await piecePages(m, "net_sheet")), ...(await piecePages(m, "marketing_plan")), ...(await piecePages(m, "listing_intake"))].join("\n"))
  const words = [/christian/i, /no kids/i, /no children/i, /young couple/i]
  check("FH NEG · the booklet prints none of the seller's protected-class words", book.length > 0 && words.every((w) => !w.test(book)), words.filter((w) => w.test(book)).map(String))
  check("FH NEG · the presentation deck prints none of them", deckT.length > 0 && words.every((w) => !w.test(deckT)))
  check("FH NEG · nor do the CMA, net sheet, marketing plan or intake", others.length > 0 && words.every((w) => !w.test(others)), words.filter((w) => w.test(others)).map(String))
  // Nothing invented in their place; the rest of what the seller said still prints, and the kit still meets the threshold or says it cannot.
  const pz = docOf(m, "leave_behind_booklet")?.metadata?.artifact?.detail?.personalisation
  check("FH · the seller's other answers still print (the worry about showings with two dogs is printed — only the screened answers are withheld) and the verdict is recorded either way", /showings with our two dogs/.test(book) && !!pz && typeof pz.met === "boolean", { met: pz?.met, ok: r.ok })
  const { withheld } = kit.kitFactsOf({ ...(await quiet(async () => (await kit.loadMeetingKitFacts(m, { brokerageId: B1, ...(await kit.resolveKitSubject(m, { brokerageId: B1, runId: RUN1 })) }, { now: NOW })).facts)) }, "Dana Reyes")
  check("FH · the snapshot records WHICH answers were withheld (sale_goals, home_strengths) — stored as said, never printed", withheld.includes("sale_goals") && withheld.includes("home_strengths"), withheld)
  need(pp, "decideBoxKit", "planPrelistingBoxKit")
  // Box-kit copy: the decision, the agent's notice and every claim it may make carry no seller words at all.
  const policy = { ...pp.resolvePresellPolicy({}).policy, boxKit: { enabled: true, maxUsdPerKit: 60, providerContractRef: "contract-1" } }
  const plan = await pp.planPrelistingBoxKit({ brokerageId: B1, contactId: C1, appointmentId: EV1, policy, verifiedAddress: true, appointmentAt: APPT, now: NOW })
  const boxCopy = [plan.agentNotice ?? "", plan.claim.text, ...pp.BOX_KIT_PIECES].join(" ")
  check("FH NEG · the box-kit copy (pieces, notice, claim) carries none of the seller's words", words.every((w) => !w.test(boxCopy)) && !boxCopy.includes(FH_STATEMENT))
}

// ═══ T23 — the optional box kit ════════════════════════════════════════════════════════════════════════════════════════
async function sectionT23() {
  section("T23 · the optional pre-listing box kit — ships only with a verified address, an approved budget, a contracted provider and a carrier receipt")
  const pp = await load("lib/listing-presentation/presell-policy.ts")
  need(pp, "resolveBoxKitPolicy", "decideBoxKit", "boxKitDeliveryClaim", "planPrelistingBoxKit", "DORMANT_BOX_KIT_PROVIDER", "BOX_KIT_PIECES")
  const base = pp.resolvePresellPolicy({}).policy
  check("setting · off by default (no setting → not enabled, no budget, no contract)", base.boxKit?.enabled === false && base.boxKit.maxUsdPerKit === null && base.boxKit.providerContractRef === null, base.boxKit)
  check("setting · 'enabled' without a per-kit budget stays OFF", pp.resolveBoxKitPolicy({ enabled: true }).enabled === false && pp.resolveBoxKitPolicy({ enabled: true, max_usd_per_kit: 0 }).enabled === false)
  const on = { ...base, boxKit: pp.resolveBoxKitPolicy({ enabled: true, max_usd_per_kit: 60, provider_contract_ref: "contract-1" }) }
  const contracted = { key: "test", contracted: true }
  const early = new Date("2027-03-01T15:00:00.000Z") // 14 days before the meeting
  const d0 = pp.decideBoxKit({ policy: base, verifiedAddress: true, appointmentAt: APPT, now: early, costUsd: 40, provider: contracted })
  check("NEG · not enabled → digital, and NO notice (a workspace that never asked for boxes is not told about one every booking)", d0.mode === "digital" && d0.reasons.includes("box_kit_not_enabled") && d0.agentNotice === null)
  const ok = pp.decideBoxKit({ policy: on, verifiedAddress: true, appointmentAt: APPT, now: early, costUsd: 40, provider: contracted })
  check("SHIP · enabled + budget ≥ cost + contracted provider + verified address + a runway long enough for real postal delivery → ship", ok.mode === "ship" && ok.reasons.length === 0, ok)
  const cases: Array<[string, any, string]> = [
    ["no verified address", { verifiedAddress: false }, "no_verified_mailing_address"],
    ["budget below the cost", { costUsd: 75 }, "box_kit_budget_below_cost"],
    ["no provider quote", { costUsd: null }, "box_kit_cost_unquoted"],
    ["provider not contracted", { provider: { key: null, contracted: false } }, "box_kit_provider_not_contracted"],
    ["meeting too soon (5 days out)", { now: new Date("2027-03-10T15:00:00.000Z") }, "runway_too_short_for_postal_delivery"],
  ]
  for (const [label, over, reason] of cases) {
    const d = pp.decideBoxKit({ policy: on, verifiedAddress: true, appointmentAt: APPT, now: early, costUsd: 40, provider: contracted, ...over })
    check(`NEG · ${label} → the digital kit, the reason named, and an honest notice to the agent`, d.mode === "digital" && d.reasons.includes(reason) && typeof d.agentNotice === "string" && /digital kit/.test(d.agentNotice), d)
  }
  G.__H.net = []
  const dormant = await pp.planPrelistingBoxKit({ brokerageId: B1, contactId: C1, appointmentId: EV1, policy: on, verifiedAddress: true, appointmentAt: APPT, now: early })
  check("DORMANT · with no contracted provider (this wave) the plan is digital, the claim is 'No box was ordered.', and ZERO calls were made", dormant.mode === "digital" && dormant.claim.state === "not_shipped" && G.__H.net.length === 0, { mode: dormant.mode, claim: dormant.claim, net: G.__H.net })
  let shipCalls = 0
  const fake = { key: "fake", contracted: true, quoteUsd: 40, ship: async (o: any) => { shipCalls++; return { ok: true as const, orderId: `ord-${o.idempotencyKey.length}`, carrierReceipt: null, tracking: null } } }
  const p1 = await pp.planPrelistingBoxKit({ brokerageId: B1, contactId: C1, appointmentId: EV1, policy: on, verifiedAddress: true, appointmentAt: APPT, now: early, provider: fake })
  check("RECEIPT · an accepted order with no carrier receipt is 'ordered, not shipped' — never 'shipped' (one call, idempotency key per appointment)", shipCalls === 1 && p1.mode === "ship" && p1.claim.state === "ordered_not_shipped" && !/shipped \(/i.test(p1.claim.text))
  const scanless = pp.boxKitDeliveryClaim({ orderId: "o1", carrierReceipt: "1Z999", deliveryScanAt: null })
  const scanned = pp.boxKitDeliveryClaim({ orderId: "o1", carrierReceipt: "1Z999", deliveryScanAt: "2027-03-08T18:00:00Z" })
  check("NEVER ARRIVED WITHOUT A SCAN · a carrier receipt says 'shipped; delivery not confirmed'; only a delivery scan says 'Delivered'", scanless.state === "shipped" && /delivery not confirmed/.test(scanless.text) && scanned.state === "delivered" && !/Delivered/.test(scanless.text))
  const unknown = await pp.planPrelistingBoxKit({ brokerageId: B1, contactId: C1, appointmentId: EV1, policy: on, verifiedAddress: true, appointmentAt: APPT, now: early, provider: { key: "x", contracted: true, quoteUsd: 40, ship: async () => ({ ok: false as const, reason: "timeout", outcomeUnknown: true }) } })
  check("UNKNOWN OUTCOME · a provider timeout falls back to digital, says reconcile before retry, and claims nothing", unknown.mode === "digital" && unknown.reasons.includes("provider_outcome_unknown_reconcile_before_retry") && unknown.claim.state === "not_shipped")
  const chain = code("lib/workflow-orchestrator/chains/listing-appt-prep.ts")
  // FOLLOW-UP: the chain now reaches planPrelistingBoxKit THROUGH the recorded door (box-kit-order.ts shipPrelistingBoxKit) — the same
  // rule (the chain's kit step decides the box through planPrelistingBoxKit and notifies the agent), followed one hop.
  const door = code("lib/listing-presentation/box-kit-order.ts")
  check("WIRED · the booking chain's kit step decides the box (planPrelistingBoxKit, via the recorded door shipPrelistingBoxKit) and notifies the agent (prelisting_box_kit_digital)", (/planPrelistingBoxKit\s*\(/.test(chain) || (/shipPrelistingBoxKit\s*\(/.test(chain) && /planPrelistingBoxKit\s*\(/.test(door))) && /planBoxKitForChain\s*\(/.test(chain) && /prelisting_box_kit_digital/.test(codeKeepStrings("lib/workflow-orchestrator/chains/listing-appt-prep.ts")))
  const box = [codeKeepStrings("lib/listing-presentation/presell-policy.ts"), ...pp.BOX_KIT_PIECES].join("\n")
  check("ORIGINAL ONLY · no '201 steps' and no '99% of asking' claim anywhere in the box kit's code or pieces", !/\b201\b[- ]?step/i.test(box) && !/99\s?% of (the )?asking/i.test(box))
}

// ═══ T23 (follow-up) — a box shipped END TO END through the chain's door ═══════════════════════════════════════════════
// Driven: lib/workflow-orchestrator/chains/listing-appt-prep.ts planBoxKitForChain → lib/listing-presentation/box-kit-order.ts
// shipPrelistingBoxKit → presell-policy planPrelistingBoxKit → the provider SEAM (a counted fixture; production stays dormant).
// The ledger, expense and notification writes are the real code against the in-memory database (agent_action_ledger's UNIQUE
// idempotency_key modelled, so the replay rides the constraint exactly as live).
const B2 = u("b", 2), U_B2 = u("a", 2)
function shipWorld(): MemClient {
  const m = memSupabase({
    brokerages: [{ id: B1, name: "Harbor Realty" }, { id: B2, name: "Other Realty" }],
    users: [{ id: U_A1, brokerage_id: B1, user_type: "agent" }, { id: U_B2, brokerage_id: B2, user_type: "agent" }],
    agent_action_ledger: [], business_expenses: [], notifications: [], tenant_policy_versions: [],
    // WAVE 159 (Y1A, G159-N01): the box ships only for a SELLER listing appointment on file (box-kit-order boxKitSubjectOf) — the
    // world now holds the appointment the box is for, in each tenant.
    calendar_events: [{ id: EV1, brokerage_id: B1, event_type: "listing_appointment" }, { id: EV1, brokerage_id: B2, event_type: "listing_appointment" }],
  }, { uuidIds: true, unique: { agent_action_ledger: [["idempotency_key"]] } })
  G.__H.mem = m
  return m
}
function fixtureProvider(receipt: string | null) {
  const calls: any[] = []
  return { calls, provider: { key: "fixture_box_provider", contracted: true, quoteUsd: 42, ship: async (o: any) => { calls.push(o); return { ok: true as const, orderId: `box-ord-${o.brokerageId.slice(0, 8)}-${calls.length}`, carrierReceipt: receipt, tracking: receipt ? `TRK-${receipt}` : null, chargedUsd: 41.5 } } } }
}
async function sectionT23Ship() {
  section("T23 · END TO END — the chain's box-kit door orders ONCE, stores the carrier receipt, claims from the stored record, books one expense line")
  const pp = await load("lib/listing-presentation/presell-policy.ts")
  const chain = await quiet(() => load("lib/workflow-orchestrator/chains/listing-appt-prep.ts"))
  need(chain, "planBoxKitForChain")
  const on = { ...pp.resolvePresellPolicy({}).policy, boxKit: pp.resolveBoxKitPolicy({ enabled: true, max_usd_per_kit: 60, provider_contract_ref: "contract-1" }) }
  const early = new Date("2027-03-01T15:00:00.000Z")
  const ctx = (b: string, user: string) => ({ brokerageId: b, contactId: C1, agentUserId: user, metadata: { appointment_id: EV1 } })
  const door = (m: MemClient, b: string, user: string, provider: any, over: { verified?: boolean; policy?: any } = {}) =>
    quiet(() => chain.planBoxKitForChain(m, ctx(b, user), over.policy ?? on, over.verified ?? true, APPT, { provider, now: early }))
  const shipRows = (m: MemClient, b: string) => (m.tables.agent_action_ledger ?? []).filter((r) => r.action === "listing.prelisting_box_kit.ship" && r.brokerage_id === b)
  const expenses = (m: MemClient, b: string) => (m.tables.business_expenses ?? []).filter((r) => r.brokerage_id === b && r.category === "prelisting_box_kit")
  const notes = (m: MemClient, b: string) => (m.tables.notifications ?? []).filter((r) => r.brokerage_id === b && r.type === "prelisting_box_kit_ordered")
  const affirmsShipped = (s: string) => /(?<!not[ _])shipped/i.test(s)
  check("T23 control · the 'shipped' finder sees an affirmative claim and ignores 'not shipped' / 'ordered_not_shipped'", affirmsShipped("Shipped (carrier receipt X)") && !affirmsShipped("it is not shipped; state ordered_not_shipped; not shipped yet"))

  // ── POSITIVE: receipt returned ──
  G.__H.net = []
  const m = shipWorld()
  const fx = fixtureProvider("1Z-FIXTURE-1")
  const r1: any = await door(m, B1, U_A1, fx.provider)
  const r2: any = await door(m, B1, U_A1, fx.provider)
  check("T23 POSITIVE · verified address + a budget that covers the quote ($42 ≤ $60) + a fixture provider that returns a carrier receipt → exactly ONE order across two runs, under the per-tenant, per-appointment key", fx.calls.length === 1 && fx.calls[0].idempotencyKey === `prelisting_box_kit:${B1}:${EV1}` && fx.calls[0].maxUsd === 60 && r1.mode === "ship" && r2.mode === "ship", { calls: fx.calls.length, r1: r1?.mode, r2: r2?.mode, reasons: r1?.reasons })
  const row = shipRows(m, B1)
  check("T23 POSITIVE · the STORED record (one agent_action_ledger row, executed) carries the provider's order id, the charged cost and the carrier receipt the provider returned", row.length === 1 && row[0].status === "executed" && row[0].provider === "fixture_box_provider" && row[0].provider_ref === r1.shipment.orderId && row[0].cost_usd === 41.5 && row[0].detail?.box_kit?.carrier_receipt === "1Z-FIXTURE-1" && row[0].detail?.box_kit?.tracking === "TRK-1Z-FIXTURE-1", row)
  check("T23 POSITIVE · the claim is 'shipped' — read back from the stored row on the first run, REPLAYED from it on the second (no second order)", r1.claim.state === "shipped" && r1.record?.fromStoredRecord === true && r1.record?.replayed === false && r2.claim.state === "shipped" && r2.record?.replayed === true && r2.record?.carrierReceipt === "1Z-FIXTURE-1" && /delivery not confirmed/.test(r1.claim.text), { r1: r1?.claim, r2: r2?.claim, rec2: r2?.record })
  const n = notes(m, B1)
  check("T23 POSITIVE · the agent is told 'shipped' with the receipt ONCE (the replay writes no second notice), and the seller's line says shipped with the receipt and that delivery is not yet confirmed", n.length === 1 && n[0].user_id === U_A1 && /Shipped \(carrier receipt 1Z-FIXTURE-1\)/.test(n[0].body) && /has shipped \(carrier receipt 1Z-FIXTURE-1\)/.test(r1.seller_claim ?? "") && /has shipped/.test(r2.seller_claim ?? "") && !/deliver(ed)? (on|to your door)|arrived/i.test(`${r1.seller_claim} ${n[0].body}`), { n, seller: r1?.seller_claim })
  const ex = expenses(m, B1)
  check("T23 POSITIVE · ONE expense line (business_expenses, category prelisting_box_kit, $41.50, naming the order) — written once although the path ran twice", ex.length === 1 && ex[0].amount === 41.5 && String(ex[0].description).includes(r1.shipment.orderId) && r1.record?.expense?.booked === true && r2.record?.expense?.booked === true, { ex, e1: r1?.record?.expense, e2: r2?.record?.expense })
  check("T23 POSITIVE · zero network requests: the fixture is the only provider reached (the production provider stays dormant)", G.__H.net.length === 0, G.__H.net)

  // The claim follows the STORED receipt, never the order alone: remove the receipt from the stored row → the replay says ordered.
  const tampered = shipRows(m, B1)[0]
  tampered.detail = { ...tampered.detail, box_kit: { ...tampered.detail.box_kit, carrier_receipt: null } }
  const r3: any = await door(m, B1, U_A1, fx.provider)
  check("T23 NEGATIVE · the claim follows the STORED receipt: with the receipt gone from the stored row, a replay says 'ordered, not shipped' — the order id alone never makes 'shipped' (and nothing is re-ordered)", fx.calls.length === 1 && r3.claim.state === "ordered_not_shipped" && !affirmsShipped(`${r3.claim.text} ${r3.seller_claim}`), { calls: fx.calls.length, claim: r3?.claim })

  // ── NEGATIVE: the provider accepts the order but returns NO carrier receipt ──
  const mN = shipWorld()
  const fxN = fixtureProvider(null)
  const n1: any = await door(mN, B1, U_A1, fxN.provider)
  const n2: any = await door(mN, B1, U_A1, fxN.provider)
  const rowN = shipRows(mN, B1)
  check("T23 NEGATIVE · order accepted, NO carrier receipt → one order, the stored record holds the order and a null receipt, and both runs claim 'ordered, not shipped'", fxN.calls.length === 1 && rowN.length === 1 && rowN[0].provider_ref === n1.shipment.orderId && rowN[0].detail?.box_kit?.carrier_receipt === null && n1.claim.state === "ordered_not_shipped" && n2.claim.state === "ordered_not_shipped", { calls: fxN.calls.length, rowN, c1: n1?.claim, c2: n2?.claim })
  const everyText = JSON.stringify({ n1, n2, rows: rowN, notes: notes(mN, B1), expenses: expenses(mN, B1) })
  check("T23 NEGATIVE · 'shipped' appears NOWHERE — not in the claim, the seller's line, the agent's notice, the stored record or the expense line", !affirmsShipped(everyText) && /not shipped yet/.test(n1.seller_claim ?? "") && notes(mN, B1).length === 1 && /not shipped yet/.test(notes(mN, B1)[0].title), everyText.match(/.{40}(?<!not[ _])shipped.{20}/i)?.[0] ?? null)

  // ── the existing refusals, through the SAME recorded door ──
  const mR = shipWorld()
  const fxR = fixtureProvider("1Z-NEVER")
  const noAddr: any = await door(mR, B1, U_A1, fxR.provider, { verified: false })
  const noBudget: any = await door(mR, B1, U_A1, fxR.provider, { policy: { ...on, boxKit: pp.resolveBoxKitPolicy({ enabled: true, provider_contract_ref: "contract-1" }) } })
  check("T23 NEGATIVE · no verified address → the digital kit, ZERO provider calls, no stored order, no expense line", noAddr.mode === "digital" && noAddr.reasons.includes("no_verified_mailing_address") && fxR.calls.length === 0 && shipRows(mR, B1).length === 0 && expenses(mR, B1).length === 0, noAddr)
  check("T23 NEGATIVE · no budget → the digital kit, ZERO provider calls, no stored order, no expense line", noBudget.mode === "digital" && noBudget.reasons.includes("box_kit_no_budget") && fxR.calls.length === 0 && shipRows(mR, B1).length === 0 && expenses(mR, B1).length === 0, noBudget)

  // ── TENANT: another brokerage with the SAME appointment and contact ids never replays B1's shipped order ──
  const fxB2 = fixtureProvider(null)
  const t: any = await door(m, B2, U_B2, fxB2.provider)
  check("T23 NEGATIVE · TENANT: brokerage B2 with the same appointment id orders its OWN box under its own key, claims from ITS record ('ordered, not shipped') and never reads B1's receipt, order or expense", fxB2.calls.length === 1 && fxB2.calls[0].idempotencyKey === `prelisting_box_kit:${B2}:${EV1}` && t.claim.state === "ordered_not_shipped" && !JSON.stringify(t).includes("1Z-FIXTURE-1") && t.shipment.orderId !== r1.shipment.orderId && shipRows(m, B2).length === 1 && expenses(m, B2).length === 1 && expenses(m, B1).length === 1, { t: t?.claim, key: fxB2.calls[0]?.idempotencyKey })
}

// ═══ 158H-3 — content truth on the printed pages (each item: one positive, one negative, read back from the PDF bytes) ═══
async function sectionContentTruth() {
  section("158H-3 · CONTENT TRUTH — one days-on-market fact, one line per roof, 'What you told us' on the deck, a zero said plainly, US spelling")
  const kit = await load("lib/listing-presentation/meeting-kit.ts")
  const BRIT = /\b(centred|centre|colour(s|ed)?|neighbour(hood)?s?|favour(ite|able|s)?|licence|metres?|analysed?|organis\w*|personalis\w*|behaviour)\b/
  const textOf = async (m: MemClient, piece: string) => flat((await piecePages(m, piece)).join("\n"))
  const setPlanDom = (m: MemClient, d: number) => { const p = m.tables.listing_presentations[0]; p.slide_deck = (p.slide_deck as any[]).map((s) => (s.layout === "marketing" ? { ...s, content: { ...s.content, predictedDom: d } } : s)) }

  // ── 1. ONE DAYS-ON-MARKET FACT ──
  const m = world({ answers: RICH, yearBuilt: 2004 }); const a: any = await assemble(kit, m)
  const deckT = await textOf(m, "presentation_deck"), bookT = await textOf(m, "leave_behind_booklet"), planT = await textOf(m, "marketing_plan")
  // The label in front of each figure, read off the RENDERED deck (wave 158 integration). This check used to end with a
  // comparison of two string literals — always true, so "the two labels differ" was never tested.
  const domRecordedLabel = /([A-Z][A-Za-z ]+): a middle of 21 days on the market/.exec(deckT)?.[1] ?? null
  const domPlanningLabel = /([A-Z][A-Za-z ]+): 24 days on market/.exec(deckT)?.[1] ?? null
  check("DOM POSITIVE · the deck prints the snapshot's RECORDED figure with its source (a middle of 21 days, 3 recorded sales) and labels its stored 24 a 'Planning assumption'; the booklet and the plan print the same recorded 21 — the two labels differ",
    a.ok && /Recorded sales near you: a middle of 21 days on the market \(the middle of 3 recorded sales, analysis dated February 28, 2027\)/.test(deckT) && /Planning assumption: 24 days on market — a figure set for planning, not a recorded sale/.test(deckT) && /middle of 21 days/.test(planT) && /21 days on the market/.test(bookT) && !/Days on market used for planning/.test(deckT) && !!domRecordedLabel && !!domPlanningLabel && domRecordedLabel !== domPlanningLabel,
    deckT.slice(Math.max(0, deckT.indexOf("Days on market")), deckT.indexOf("Days on market") + 500))
  check("DOM NEGATIVE · a deck whose stored figure (24) disagrees with the snapshot (21) does NOT print it silently — the slide says the two differ", /The planning assumption \(24 days\) differs from the recorded middle \(21 days\)/.test(deckT), deckT.slice(Math.max(0, deckT.indexOf("Days on market")), deckT.indexOf("Days on market") + 500))
  const mSame = world({ answers: RICH, yearBuilt: 2004 }); setPlanDom(mSame, 21); await assemble(kit, mSame, ["presentation_deck"])
  const deckSame = await textOf(mSame, "presentation_deck")
  check("DOM NEGATIVE control · when the stored planning figure EQUALS the recorded middle (21 = 21), no disagreement is announced, and both labelled lines still print", /Planning assumption: 21 days/.test(deckSame) && /Recorded sales near you: a middle of 21 days/.test(deckSame) && !/differs from the recorded middle/.test(deckSame), deckSame.slice(Math.max(0, deckSame.indexOf("Days on market")), deckSame.indexOf("Days on market") + 400))

  // ── 2. ONE LINE PER PIECE OF WORK ──
  const story = (t: string) => t.slice(t.indexOf("Your home's story", t.indexOf("CHAPTER 2")), t.indexOf("CHAPTER 3"))
  const s1 = story(bookT)
  check("ROOF POSITIVE · the 2021 roof prints ONCE — the specific line 'New roof, June 2021' with its attribution (the seller, the door, the date) — and no 'Roof put on about 2021'", (s1.match(/roof/gi) ?? []).length === 1 && /New roof, June 2021 \(the seller, when booking online, February 27, 2027; not independently verified/.test(s1) && !/Roof put on about 2021/.test(s1), s1)
  const m2 = world({ answers: { ...RICH, roof_year: ans(2004) }, yearBuilt: 2004 }); await assemble(kit, m2, ["leave_behind_booklet"])
  const s2 = story(await textOf(m2, "leave_behind_booklet"))
  check("ROOF NEGATIVE · two DIFFERENT jobs stay two lines: a roof update in 2021 and a roof-year answer of 2004 both print, and the 2021 roof and the 2023 kitchen remodel both print (no merge on a bare keyword)", /New roof, June 2021/.test(s2) && /Roof put on about 2004/.test(s2) && /Kitchen remodel, March 2023/.test(s1) && /New roof, June 2021/.test(s1), { s2, s1 })

  // ── 3. "WHAT YOU TOLD US" ON THE DECK ──
  const deckPages = await piecePages(m, "presentation_deck")
  check("TOLD-US POSITIVE · the deck's page 2 is 'What you told us': the seller's own words, attributed (who, which door, when)", /^What you told us/.test(flat(deckPages[1] ?? "")) && /“Be settled near my daughter in Tampa before August”/.test(deckPages[1] ?? "") && /told by the seller, when booking online, February 27, 2027/.test(flat(deckPages[1] ?? "")), (deckPages[1] ?? "").slice(0, 400))
  const mFH = world({ answers: FH, yearBuilt: 2004 }); await assemble(kit, mFH, ["presentation_deck"])
  const fhDeck = await piecePages(mFH, "presentation_deck")
  check("TOLD-US NEGATIVE · on the deck's told-us page, the seller's screened words stay withheld (no 'Christian', 'no kids', 'young couple') while the unscreened answers print", /^What you told us/.test(flat(fhDeck[1] ?? "")) && !/Christian|no kids|young couple|no children/i.test(fhDeck.join("\n")) && /showings with our two dogs/.test(fhDeck[1] ?? ""), (fhDeck[1] ?? "").slice(0, 400))

  // ── 4. A ZERO IS SAID, NOT COMPARED ──
  check("ACTIVE POSITIVE · no listing on file prints as a plain, dated sentence — never '0 comparable homes for sale'", /No competing listing is on file in this analysis \(dated February 28, 2027\)/.test(bookT) && !/\b0 comparable homes? for sale/.test(bookT), bookT.slice(bookT.indexOf("Your market in numbers"), bookT.indexOf("Your market in numbers") + 500))
  const m4 = world({ answers: RICH, yearBuilt: 2004 })
  m4.tables.cma_comparables.push(comp(u("5", 8), "3 Pine Road", 0, "2027-02-20", { status: "active", sale_price: null, list_price: 439000, adjusted_price: null, sale_date: null }), comp(u("5", 9), "9 Elm Way", 0, "2027-02-21", { status: "active", sale_price: null, list_price: 447000, adjusted_price: null, sale_date: null }))
  await assemble(kit, m4, ["leave_behind_booklet"])
  const b4 = await textOf(m4, "leave_behind_booklet")
  check("ACTIVE NEGATIVE control · with 2 listings on file the count prints as before ('2 comparable homes for sale right now — the homes buyers will compare with yours') and the zero sentence does not", /2 comparable homes for sale right now — the homes buyers will compare with yours/.test(b4) && !/No competing listing is on file/.test(b4), b4.slice(b4.indexOf("Your market in numbers"), b4.indexOf("Your market in numbers") + 500))

  // ── 5. US SPELLING ──
  const cmaT = await textOf(m, "cma_report")
  check("SPELLING POSITIVE · the CMA prints the stored narrative's 'centred' as 'centered', and the STORED value is untouched", /range centered near the target/.test(cmaT) && /centred/.test(String(m.tables.listing_presentations[0].cma_narrative)), cmaT.slice(cmaT.indexOf("Price range"), cmaT.indexOf("Price range") + 300))
  const six = [deckT, cmaT, await textOf(m, "net_sheet"), planT, await textOf(m, "listing_intake"), bookT]
  const brit = six.map((t) => t.match(BRIT)?.[0] ?? null)
  const m5 = world({ answers: RICH, yearBuilt: 2004 }); m5.tables.listing_presentations[0].cma_narrative = "Buyers near Centre Street favour a range centred on recent sales."
  await assemble(kit, m5, ["cma_report"]); const c5 = await textOf(m5, "cma_report")
  check("SPELLING NEGATIVE · none of the six printed pieces carries a British spelling, and a proper noun ('Centre Street') is NOT rewritten while 'favour' / 'centred' are", six.every((t) => t.length > 0) && brit.every((x) => x === null) && /Buyers near Centre Street favor a range centered on recent sales/.test(c5), { brit, c5: c5.slice(c5.indexOf("Buyers"), c5.indexOf("Buyers") + 120) })
  check("SPELLING control · the same finder sees 'centred' and 'colour'", BRIT.test("a range centred") && BRIT.test("the colour"))
}

// ═══ T24 — Xara absent ═════════════════════════════════════════════════════════════════════════════════════════════════
function walk(dir: string, out: string[] = []): string[] {
  const abs = join(ROOT, dir)
  if (!existsSync(abs)) return out
  for (const e of readdirSync(abs, { withFileTypes: true })) {
    if (e.name === "node_modules" || e.name.startsWith(".")) continue
    const rel = join(dir, e.name)
    if (e.isDirectory()) walk(rel, out)
    else if (/\.(ts|tsx)$/.test(e.name)) out.push(rel)
  }
  return out
}
async function sectionT24() {
  section("T24 · Xara is a dormant option — zero calls, imported by nothing in the product, and every PDF renders without it")
  // The dormant adapter file (lib/documents/xara-adapter.ts) is retired: nothing imported it, so it proved only itself. What is
  // held now is the rule the directive states — Xara is NOT in the product, and every PDF renders without it.
  const productFiles = [...walk("app"), ...walk("lib"), ...walk("components")]
  const XARA_CODE = /\bxara\b|xc-api-key|prod-mw/i
  const naming = productFiles.filter((f) => XARA_CODE.test(blankStrings(stripComments(raw(f)))) || /xara-adapter|xaraxone|xc-api-key|prod-mw/i.test(stripComments(raw(f))))
  check(`NOT INTEGRATED · no product file under app/, lib/ or components/ carries Xara code, a Xara module, endpoint or key name (${productFiles.length} files read, comments stripped)`, productFiles.length > 1000 && naming.length === 0, naming)
  check("NOT INTEGRATED control · the same scan sees an import of a Xara module, a Xara identifier and its key header in a fixture, and ignores a comment",
    /xara-adapter|xaraxone|xc-api-key|prod-mw/i.test(stripComments(`import { X } from "@/lib/documents/xara-adapter"`)) && XARA_CODE.test(blankStrings(stripComments("const editor = xara.open(doc)")))
    && /xc-api-key/i.test(stripComments(`headers: { "xc-api-key": k }`)) && !XARA_CODE.test(blankStrings(stripComments("// Xara is not contracted\nconst a = 1"))))
  check("RETIRED · lib/documents/xara-adapter.ts is gone and the tombstone at the survivor names where the open questions went", !existsSync(join(ROOT, "lib", "documents", "xara-adapter.ts")) && /TOMBSTONE[^\n]*xara-adapter\.ts[\s\S]{0,700}WAVE158-OWNER-ACTION-SHEET\.md/.test(raw("lib/listing-presentation/meeting-kit.ts")) && /five open questions/.test(raw("docs/operations/WAVE158-OWNER-ACTION-SHEET.md")))
  const kit = await load("lib/listing-presentation/meeting-kit.ts")
  G.__H.net = []
  const m = world({ answers: RICH }); const a = await assemble(kit, m)
  const ed = docOf(m, "leave_behind_booklet")?.metadata?.artifact?.detail?.editor
  check("T24 · with Xara absent, all six pieces render and store as PDFs, the record names the native producer, and the assembly made ZERO network calls", a.ok && a.pieces.every((p: any) => p.ok) && PIECES.every((p) => !!docOf(m, p)) && ed === "native_pdf_producer" && G.__H.net.length === 0, { ed, net: G.__H.net })
}

// ═══ W157 #5 / C21 — the mailed letter is a stored artifact ═════════════════════════════════════════════════════════════
async function sectionMail() {
  section("#5 · C21 — the pre-listing letter is a STORED artifact (exact bytes, hash, version, who released it) with a delivery record")
  const pp = await load("lib/listing-presentation/presell-policy.ts")
  need(pp, "prelistingMailArtifact")
  const html = "<html><body><p>Dear Jane, ...</p></body></html>"
  const { createHash } = await import("node:crypto")
  const sha = createHash("sha256").update(Buffer.from(html, "utf8")).digest("hex")
  const rec = pp.prelistingMailArtifact({ piece: "letter", mailed: { kind: "rendered_html", content: html, sha256: sha, byteSize: Buffer.byteLength(html) }, version: 1, releasedBy: "tenant_policy:prelisting_presell.postal_kit", releaseBasis: "policy stored", providerKey: "lob", orderId: "ltr_123", success: true, estimatedArrival: { earliest: "2027-03-06", latest: "2027-03-09" } })
  check("ARTIFACT · hash, size, version, who released it and where the exact bytes are stored", rec.mailed_artifact?.sha256 === sha && rec.mailed_artifact.byte_size === Buffer.byteLength(html) && rec.mailed_artifact.version === 1 && rec.mailed_artifact.released_by === "tenant_policy:prelisting_presell.postal_kit" && rec.mailed_artifact.stored_in === "direct_mail_campaigns.copy_text", rec)
  check("DELIVERY · the provider's order id is the receipt, and an accepted order is NEVER a delivery", rec.delivery.order_id === "ltr_123" && rec.delivery.status === "accepted_by_provider" && rec.delivery.delivered === false)
  const os = code("lib/direct-mail/orchestrate-send.ts")
  check("WIRED · orchestrateRenderAndSend returns exactly what it handed the provider (`mailed`)", /mailed\s*:\s*\{/.test(os) && /rendered_html/.test(codeKeepStrings("lib/direct-mail/orchestrate-send.ts")))
  const chain = codeKeepStrings("lib/workflow-orchestrator/chains/listing-appt-prep.ts")
  const step = chain.slice(chain.indexOf('key: "send_pre_listing_kit"'))
  check("WIRED · the kit step stores the letter's exact HTML in copy_text and the artifact + delivery record in template_provenance, hashing the bytes", /copy_text:\s*result\.mailed\?\.kind === "rendered_html"/.test(step) && /template_provenance:\s*mailedRecord/.test(step) && /createHash\("sha256"\)/.test(chain))
}

// ═══ MEETING REEL — the kit READS the priced reel the drip queued (the agent's meeting material), tenant-pinned ═══════════════
async function sectionMeetingReel() {
  section("MEETING REEL · the kit shows the agent's comparable-sales reel for THIS tenant only; a refused read says so, never 'none'")
  const kit = await load("lib/listing-presentation/meeting-kit.ts")
  const B2 = u("b", 2)
  const reelRow = (id: string, brokerageId: string, url: string, created: string, status = "succeeded") =>
    ({ id, brokerage_id: brokerageId, composition_id: "CMAReel", entity_type: "listing_presentation", entity_id: PRES1, render_status: status, output_url: status === "succeeded" ? url : null, error_message: null, created_at: created })
  const read = (m: MemClient) => quiet(() => kit.readMeetingKit({ brokerageId: B1, actorUserId: U_A1, actorUserType: "agent", runId: RUN1 }, { client: m, now: NOW }))
  const FOREIGN = "https://public.example.test/video-assets/compositions/OTHER-TENANT-reel.mp4"
  const OURS = "https://public.example.test/video-assets/compositions/OUR-reel.mp4"

  // Another tenant's FINISHED reel under the same presentation id (the newest row in the table) — and nothing of ours.
  const m1 = world({ answers: RICH })
  m1.tables.remotion_composition_renders = [reelRow(u("9", 2), B2, FOREIGN, "2027-03-02T12:00:00.000Z")]
  const r1 = await read(m1)
  check("MEETING REEL NEGATIVE (tenant predicate) — another tenant's reel for the SAME presentation id is NOT returned: the state is 'none' and its address appears nowhere in the read",
    r1.ok === true && r1.meetingReel?.state === "none" && r1.meetingReel?.url === null && !JSON.stringify(r1).includes("OTHER-TENANT"), r1.ok ? r1.meetingReel : r1)
  // Ours added (OLDER than the foreign row) → ready with OUR address, never the newer foreign one.
  m1.tables.remotion_composition_renders.push(reelRow(u("9", 1), B1, OURS, "2027-03-01T16:00:00.000Z"))
  const r2 = await read(m1)
  check("MEETING REEL POSITIVE — the kit read returns 'ready' with THIS tenant's reel address (the read can say yes: the same fixture plus our row)",
    r2.ok === true && r2.meetingReel?.state === "ready" && r2.meetingReel?.url === OURS && r2.meetingReel?.renderId === u("9", 1) && !JSON.stringify(r2).includes("OTHER-TENANT"), r2.ok ? r2.meetingReel : r2)
  // Still rendering → in_progress (the playable-video vocabulary), no address.
  const m3 = world({ answers: RICH })
  m3.tables.remotion_composition_renders = [reelRow(u("9", 3), B1, OURS, "2027-03-01T16:00:00.000Z", "queued")]
  const r3 = await read(m3)
  check("MEETING REEL — a reel still being made reads 'in_progress' with no link", r3.ok === true && r3.meetingReel?.state === "in_progress" && r3.meetingReel?.url === null, r3.ok ? r3.meetingReel : r3)
  // The read REFUSED (RLS-shaped error on remotion_composition_renders only): unreadable, with the reason — never 'none'.
  const m4 = world({ answers: RICH })
  m4.tables.remotion_composition_renders = [reelRow(u("9", 1), B1, OURS, "2027-03-01T16:00:00.000Z")]
  const refusing = new Proxy(m4, { get(t: any, p) {
    if (p !== "from") return t[p]
    return (tbl: string) => {
      if (tbl !== "remotion_composition_renders") return t.from(tbl)
      const b: any = new Proxy({}, { get(_o, k) { return k === "then" ? (res: any) => res({ data: null, error: { message: "permission denied for table remotion_composition_renders", code: "42501" } }) : () => b } })
      return b
    }
  } }) as MemClient
  const r4 = await read(refusing)
  check("MEETING REEL NEGATIVE — a REFUSED read returns 'unreadable' with the refusal in the reason, never 'none' and never a link",
    r4.ok === true && r4.meetingReel?.state === "unreadable" && /permission denied/.test(String(r4.meetingReel?.reason)) && r4.meetingReel?.url === null, r4.ok ? r4.meetingReel : r4)
  const r5 = await read(m4)
  check("[control] the SAME world read through a client that answers returns 'ready' — the refusal, not the fixture, made it unreadable", r5.ok === true && r5.meetingReel?.state === "ready" && r5.meetingReel?.url === OURS, r5.ok ? r5.meetingReel : r5)
  // The door and the card (stripped source; the strings are the card's words).
  const action = codeKeepStrings("app/actions/meeting-kit-actions.ts")
  const getter = action.slice(action.indexOf("export async function getMeetingKitAction"), action.indexOf("export async function assembleMeetingKitAction"))
  check("WIRED · getMeetingKitAction (the one session-gated kit door) carries the reel, with a link ONLY when it is ready (signed through documentOpenHref)",
    /meetingReel:\s*\{\s*state:\s*r\.meetingReel\.state,\s*openHref:\s*r\.meetingReel\.state === "ready" \? documentOpenHref\(r\.meetingReel\.url\) : null/.test(getter) && getter.indexOf("getAgentContext()") >= 0 && getter.indexOf("getAgentContext()") < getter.indexOf("readMeetingKit("))
  const panel = codeKeepStrings("app/components/features/listing-appointment/listing-appt-copilot-panel.tsx")
  check("WIRED · the kit card shows ONE row 'Comparable-sales reel (for the meeting)', says it shows comparable sale prices and is not sent to the seller before the meeting, and offers 'Open' only when ready",
    (panel.match(/Comparable-sales reel \(for the meeting\)/g) ?? []).length === 1 && /comparable homes[\s\S]{0,120}not sent to the seller before the meeting/.test(panel) && /kit\.meetingReel\.state === "ready" && kit\.meetingReel\.openHref/.test(panel))
}

async function main() {
  console.log(`WAVE 158H — the meeting kit about THIS seller, the box kit, the stored letter, Xara dormant (root: ${ROOT === process.cwd() ? "worktree" : ROOT})`)
  for (const [name, fn] of [["T58", sectionT58], ["KIT", sectionKit], ["T21/T07/T22", sectionAnswers], ["T18", sectionT18], ["CONSISTENCY", sectionConsistency], ["PRINT", sectionPrint], ["FAIR HOUSING", sectionFairHousing], ["T23", sectionT23], ["T23 END TO END", sectionT23Ship], ["158H-3 CONTENT TRUTH", sectionContentTruth], ["T24", sectionT24], ["#5", sectionMail], ["MEETING REEL", sectionMeetingReel]] as const) {
    try { await fn() } catch (e) { check(`§${name} could not run: ${(e as Error)?.message ?? e}`, false) }
  }
  console.log(`\n${passed} passed, ${failed} failed`)
  console.log(failed === 0 ? "WAVE158_H_PASS" : "WAVE158_H_FAIL")
  console.log("BLIND SPOTS:")
  console.log("  - SIMULATED: in-memory database and storage; no live RLS or bucket. The booking chain's kit step is read from source (its box-kit and mailed-artifact wiring), not driven.")
  console.log("  - The box-kit provider is a test double and the dormant contract; no real print-and-ship provider exists to exercise (none is contracted).")
  console.log("  - T23 END TO END drives the chain's door planBoxKitForChain (not the whole booking chain step): the address resolver and the Lob letter leg are not run around it; the carrier receipt is what the fixture returns, and no later carrier event (a receipt arriving after the order, a delivery scan) is driven.")
  console.log("  - Personalisation is judged on the booklet (the document the gate composes); the deck is 157D's and prints no seller words — it is checked for the fair-housing negative only.")
  console.log("  - Page text is read with pdf.js; layout quality (whitespace, imagery) is judged by eye on the contact sheets, not here.")
  console.log("  - MEETING REEL: readMeetingKit is driven with the reel rows planted (no render runs); the action and the card are judged by stripped source, not by a signed-in session or a rendered page. The 'Open' link of a public-bucket reel is the stored address itself (documentOpenHref passes a non-docref value through).")
  process.exit(failed === 0 ? 0 : 1)
}
main()
