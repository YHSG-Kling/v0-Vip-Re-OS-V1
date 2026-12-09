/**
 * scripts/wave159-y1a-guard.ts — WAVE 159, round Y, lane Y1A (owner addendum 2026-12-09 §1A, §1B, §1C, §1E). Gates G159-N01,
 * G159-N02, G159-N03 (the deck-version half) and G159-N07, each with one POSITIVE and one NEGATIVE driven through the real product
 * door, against the in-memory database (scripts/in-memory-supabase.ts). No live database, no provider, no send, no network: the
 * box-kit provider is a COUNTED fixture, fetch is refused, and the model is never reached (the kit's doors here use none).
 *
 *   N01 — a buyer appointment never reaches the box-kit provider (box-kit-order shipPrelistingBoxKit); the printed seller piece's
 *         tracked QR opens the seller's access-controlled digital plan (the same address every box piece uses), print-ready.
 *   N02 — intake is a bonus: with NO seller answers the booklet keeps every chapter (marked discussion items, never shortened)
 *         and the deck carries every chapter of the full presentation; the ask goes to the agent as a non-blocking task.
 *   N03 — a late seller answer makes a NEW deck version that cites who said it and when; the earlier approval does not cover it
 *         (getApprovedDeck refuses until a person approves the new bytes); a claim with no answer or record is never printed.
 *   N07 — the seller copy (seller_distribution) carries no seller figure: raw PDF bytes, the extracted text and every section's
 *         narration text are searched for each private figure (scripts/figure-absence.ts mentionsFigure) → zero; the agent's
 *         meeting copy carries them (control). ONE closing-cost engine (a source census, with its finder control).
 *
 * TIME: every date derives from the run (an hour-floored now). RED AT BASE: W159Y1A_ROOT=<pre-round tree>.
 * Writes nothing inside the repository.
 */
import { existsSync, readFileSync, statSync, readdirSync } from "node:fs"
import { join } from "node:path"
import { pathToFileURL } from "node:url"
import { registerHooks, createRequire } from "node:module"
import { inflateSync } from "node:zlib"
import { stripComments, blankStrings } from "./strip-comments"
import { memSupabase, type MemClient } from "./in-memory-supabase"
import { mentionsFigure, figureFinderControl } from "./figure-absence"

const ROOT = process.env.W159Y1A_ROOT || process.cwd()
const ORIGIN = "https://app.example.test"
process.env.NEXT_PUBLIC_APP_URL = ORIGIN
let passed = 0, failed = 0
const fails: string[] = []
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; console.log(`  ✓ ${name}`) } else { failed++; fails.push(name); console.log(`  ✗ ${name}${detail !== undefined ? `\n      ${JSON.stringify(detail)?.slice(0, 700)}` : ""}`) }
}
const section = (s: string) => console.log(`\n═══ ${s} ═══`)
const code = (f: string) => { const p = join(ROOT, f); return existsSync(p) ? blankStrings(stripComments(readFileSync(p, "utf8"))) : "" }

// ── ids ──────────────────────────────────────────────────────────────────────────────────────────────────────────────────
const u = (p: string, n: number) => `${p}${String(n).padStart(7, "0")}-0000-4000-8000-000000159a1a`
const B1 = u("b", 1), U_A1 = u("a", 1), AG_A1 = u("e", 1), PRES1 = u("d", 1), RUN1 = u("c", 1), CMA1 = u("f", 1), C1 = u("1", 1), EV1 = u("2", 1), DOC1 = u("3", 1)
const EV_BUY = u("2", 2), EV_BUYP = u("2", 3), PRES_BUYP = u("d", 2), C_BUY = u("1", 2)

// ── seams (installed BEFORE any app module loads) ─────────────────────────────────────────────────────────────────────────
const G = globalThis as any
G.__Y = { mem: null as MemClient | null, net: [] as string[] }
const BY_SPEC: Record<string, string> = {
  "server-only": "export {}",
  "next/cache": "export function revalidatePath(){}; export function revalidateTag(){}; export function unstable_noStore(){}; export function unstable_cache(f){ return f }",
  "next/headers": "export async function headers(){ return new Map() }; export async function cookies(){ return { get(){}, getAll(){ return [] }, set(){}, delete(){} } }",
  "@/lib/supabase/server": "export async function createClient(){ return globalThis.__Y.mem }; export async function createServerClient(){ return globalThis.__Y.mem }",
  "@/lib/supabase/service": "export function createServiceClient(){ return globalThis.__Y.mem }",
  "@/lib/ai/models": "export const generateTextRouted = async () => { globalThis.__Y.net.push('ai'); return { text: '' } }; export const generateText = async () => { globalThis.__Y.net.push('ai'); return { text: '' } }",
}
for (const k of Object.keys(process.env)) if (/RENTCAST|BATCHDATA|PERPLEXITY|IDX_?BROKER|DATAFINITI|ATTOM|OPENAI|ANTHROPIC|AI_GATEWAY|GOOGLE_MAPS|MAPBOX|XARA|LOB_/i.test(k)) delete process.env[k]
globalThis.fetch = (async (url: unknown) => { G.__Y.net.push(`fetch:${String(url).slice(0, 60)}`); throw new Error("network refused by the proof") }) as typeof fetch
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
const load = async (p: string): Promise<any> => { if (!existsSync(join(ROOT, p))) throw new Error(`${p} does not exist in ${ROOT}`); return import(pathToFileURL(join(ROOT, p)).href) }
let quietDepth = 0
let quietSaved: any = null
const quiet = async <T = any,>(fn: () => Promise<T>): Promise<T> => {
  if (quietDepth++ === 0) { quietSaved = [console.warn, console.error, console.log]; console.warn = () => {}; console.error = () => {}; console.log = () => {} }
  try { return await fn() } finally { if (--quietDepth === 0) { [console.warn, console.error, console.log] = quietSaved } }
}

// ── PDF readers (read bytes; never compose them) ──────────────────────────────────────────────────────────────────────────
const req = createRequire(join(process.cwd(), "package.json"))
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
/** The raw file as text, with every compressed stream inflated beside it (what a byte search of the PDF can see). */
async function rawBytesText(bytes: Uint8Array): Promise<string> {
  const { PDFDocument, PDFName, PDFRawStream } = req("pdf-lib")
  const doc = await PDFDocument.load(bytes)
  const parts = [Buffer.from(bytes).toString("latin1")]
  for (const [, obj] of doc.context.enumerateIndirectObjects()) {
    if (!(obj instanceof PDFRawStream)) continue
    try { parts.push(Buffer.from(obj.dict.get(PDFName.of("Filter")) ? inflateSync(obj.contents) : obj.contents).toString("latin1")) } catch { /* an image stream */ }
  }
  return parts.join("\n")
}
async function linkUris(bytes: Uint8Array): Promise<string[]> {
  const { PDFDocument, PDFName, PDFDict, PDFString, PDFHexString } = req("pdf-lib")
  const doc = await PDFDocument.load(bytes)
  const out: string[] = []
  for (const page of doc.getPages()) {
    const annots = page.node.Annots()
    for (let i = 0; annots && i < annots.size(); i++) { const uri = annots.lookup(i, PDFDict).lookupMaybe(PDFName.of("A"), PDFDict)?.lookupMaybe(PDFName.of("URI"), PDFString, PDFHexString); if (uri) out.push(uri.decodeText()) }
  }
  return out
}

// ── TIME: from the run ───────────────────────────────────────────────────────────────────────────────────────────────────
const NOW = new Date(Math.floor(Date.now() / 3_600_000) * 3_600_000)
const at = (days: number, hours = 0) => new Date(NOW.getTime() + days * 86_400_000 + hours * 3_600_000).toISOString()
const day = (days: number) => at(days).slice(0, 10)
const APPT = at(13), BUILT = at(-1), NY = "America/New_York"
const LOW = 410000, MID = 432500, HIGH = 455000
const NET = [
  { pricePoint: "conservative", listPrice: LOW, estimatedCommission: 0, estimatedClosingCosts: 5585, estimatedSellerProceeds: LOW - 5585 },
  { pricePoint: "target", listPrice: MID, estimatedCommission: 0, estimatedClosingCosts: 5828, estimatedSellerProceeds: MID - 5828 },
  { pricePoint: "aspirational", listPrice: HIGH, estimatedCommission: 0, estimatedClosingCosts: 6070, estimatedSellerProceeds: HIGH - 6070 },
]
/** Every seller-specific figure the agent copy may print and the seller copy must not. */
const PRIVATE = [LOW, MID, HIGH, ...NET.flatMap((r) => [r.estimatedClosingCosts, r.estimatedSellerProceeds])]
const figureRe = (n: number) => new RegExp(`(?<![0-9])${String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ",?")}(?![0-9])`)
const PLAN = { comingSoonStrategy: "Coming Soon for a week while photos are finished.", photographyPlan: "Professional photography and a floor plan.", digitalChannels: ["MLS", "Instagram"], printChannels: [], mlsHighlights: [], predictedDom: 24 }
const DESCRIPTION = "A three-bedroom home on a quiet street. It has a brand-new roof and a renovated kitchen."
const DECK = [
  { title: "12 Oak Street, Pace, FL", layout: "title", content: { description: DESCRIPTION, propertyFacts: { beds: 3, baths: 2, sqft: 1840, yearBuilt: 1998 } } },
  { title: "Estimated Value Range", layout: "value-range", content: { low: LOW, mid: MID, high: HIGH, narrative: "Recent nearby sales support the range." } },
  { title: "Net to You at 3 Price Points", layout: "net-sheet", content: { rows: NET } },
  { title: "Marketing Plan", layout: "marketing", content: PLAN },
]
const comp = (id: string, address: string, price: number, saleDate: string) => ({ id, cma_id: CMA1, address, status: "closed", sale_price: price, list_price: null, adjusted_price: price + 4200, sale_date: saleDate, source_provider: "rentcast", bedrooms: 3, bathrooms: 2, square_feet: 1800, days_on_market: 21, adjustments: [{ type: "sqft", amount: 3200, rationale: "40 sq ft smaller" }] })
const ans = (value: unknown, when: string) => ({ value, said_by: "seller", said_by_user_id: null, door: "seller_self_booking", at: when })

function world(o: { answers: Record<string, unknown> | null }): MemClient {
  const m = memSupabase({
    brokerages: [{ id: B1, name: "Harbor Realty", primary_color: "#1f4e79", license_number: "BK3001", license_state: "FL", is_demo: false, city: "Pace", state: "FL" }],
    users: [{ id: U_A1, brokerage_id: B1, user_type: "agent", status: "active", first_name: "Dana", last_name: "Reyes", email: "dana@harbor.test", phone: "555-0100", location_id: null, deleted_at: null, team_id: null, email_signature: null }],
    agents: [{ id: AG_A1, user_id: U_A1, brokerage_id: B1, team_id: null, is_active: true, public_slug: "dana-reyes", license_number: "SL0012345", license_state: "FL", bio: null, specializations: [], languages: [] }],
    agent_licenses: [{ agent_id: AG_A1, license_number: "SL0012345", license_state: "FL" }],
    organization_members: [],
    brand_voice_profile: [{ id: u("7", 1), brokerage_id: B1, agent_id: AG_A1, team_id: null, is_active: true, tagline: "Calm plans, clear numbers.", key_brand_messages: [], mission_statement: null, tone: "warm", formality_level: "medium", preferred_words: [], prohibited_words: [] }],
    workflow_runs: [{ id: RUN1, brokerage_id: B1, chain_key: "listing-appt-prep", contact_id: C1, listing_id: null, agent_user_id: U_A1, status: "completed", metadata: { appointment_date: APPT }, step_outputs: { generate_cma: { cmaId: CMA1 }, generate_presentation: { presentationId: PRES1 } } }],
    workflow_run_steps: [],
    listing_presentations: [
      { id: PRES1, brokerage_id: B1, agent_user_id: U_A1, contact_id: C1, appointment_id: EV1, appointment_at: APPT, property_address: "12 Oak Street, Pace, FL", state: "FL", presentation_type: "listing",
        cma_low_value: LOW, cma_mid_value: MID, cma_high_value: HIGH, cma_confidence: 0.78, cma_narrative: "The adjusted closed sales support the range.", net_sheet: NET, marketing_plan: PLAN, slide_deck: DECK, packet_document_id: DOC1, built_at: BUILT, created_at: BUILT, status: "ready" },
      { id: PRES_BUYP, brokerage_id: B1, agent_user_id: U_A1, contact_id: C_BUY, appointment_id: EV_BUYP, appointment_at: APPT, property_address: null, state: "FL", presentation_type: "buyer_consultation", built_at: BUILT, created_at: BUILT, status: "ready" },
    ],
    calendar_events: [
      { id: EV1, brokerage_id: B1, start_at: APPT, timezone_name: NY, status: "confirmed", event_type: "listing_appointment" },
      { id: EV_BUY, brokerage_id: B1, start_at: APPT, timezone_name: NY, status: "confirmed", event_type: "buyer_consultation" },
      { id: EV_BUYP, brokerage_id: B1, start_at: APPT, timezone_name: NY, status: "confirmed", event_type: "listing_appointment" },
    ],
    cma_reports: [{ id: CMA1, brokerage_id: B1, contact_id: C1, property_address: "12 Oak Street, Pace, FL", comparable_count: 3, created_at: at(-2), expires_at: at(28), avm_baseline_value: null, avm_baseline_unavailable_reason: "no estimate returned", square_feet: 1840 }],
    cma_comparables: [comp(u("5", 1), "18 Oak Street", 421000, day(-40)), comp(u("5", 2), "7 Birch Lane", 436000, day(-80)), comp(u("5", 3), "22 Cedar Court", 445500, day(-120))],
    documents: [{ id: DOC1, brokerage_id: B1, contact_id: C1, document_type: "listing_agreement", status: "needs_agent_input", state_code: "FL", metadata: { packet_type: "listing", required_forms: ["Exclusive Right of Sale Listing Agreement"] } }],
    contacts: [{ id: C1, contact_id: u("6", 1), brokerage_id: B1, first_name: "Jane", last_name: "Seller", agent_id: AG_A1 }, { id: C_BUY, contact_id: u("6", 2), brokerage_id: B1, first_name: "Bo", last_name: "Buyer", agent_id: AG_A1 }],
    seller_intakes: o.answers === null ? [] : [{ id: u("4", 1), brokerage_id: B1, contact_id: C1, calendar_event_id: EV1, listing_id: null, agent_user_id: U_A1, status: "answered", opened_door: "seller_self_booking", answers: o.answers, requests: [], deferred_at: null, created_at: at(-3) }],
    social_media_accounts: [{ id: u("8", 1), brokerage_id: B1, user_id: U_A1, agent_id: AG_A1, platform: "instagram", account_name: "@danasells", is_active: true }],
    brokerage_settings: [{ brokerage_id: B1, idx_api_key: null, settings: {} }],
    property_upgrades: [], generated_documents: [], qr_codes: [], agent_action_ledger: [], notifications: [], tasks: [], business_expenses: [], tenant_policy_versions: [], lead_magnet_promises: [], team_members: [], user_role_assignments: [],
    locations: [], teams: [], transaction_coordinators: [], older_persons_verifications: [], brokerage_brand_settings: [], ai_identity_profiles: [], farm_territories: [], distribution_finals: [],
  }, { uuidIds: true, unique: { agent_action_ledger: [["idempotency_key"]] } })
  const uploads: Array<{ bucket: string; path: string; bytes: Uint8Array }> = []
  ;(m as any).storage = { from: (bucket: string) => ({
    upload: async (path: string, bytes: Uint8Array) => { uploads.push({ bucket, path, bytes: new Uint8Array(bytes) }); return { data: { path }, error: null } },
    remove: async () => ({ data: [], error: null }),
    getPublicUrl: (p: string) => ({ data: { publicUrl: `https://public.example.test/${bucket}/${p}` } }),
    createSignedUrl: async (p: string) => ({ data: { signedUrl: `https://signed.example.test/${bucket}/${p}?t=1` }, error: null }),
  }) }
  ;(m as any).__uploads = uploads
  G.__Y.mem = m
  return m
}
const bytesOf = (m: MemClient, d: any): Uint8Array | null => {
  const mm = /^docref:\/\/([^/]+)\/(.+)$/.exec(String(d?.blob_url ?? "")); if (!mm) return null
  return ((m as any).__uploads as Array<{ bucket: string; path: string; bytes: Uint8Array }>).find((x) => x.bucket === mm[1] && (x.path === mm[2] || x.path === decodeURIComponent(mm[2])))?.bytes ?? null
}
const docs = (m: MemClient, type: string, sourceId: string) => (m.tables.generated_documents ?? []).filter((r) => r.document_type === type && r.metadata?.source_id === sourceId).sort((a, b) => (a.metadata?.artifact?.version ?? 0) - (b.metadata?.artifact?.version ?? 0))
const SELLER_LINE = `${PRES1}--seller_distribution`
const assemble = (kit: any, m: MemClient) => quiet(() => kit.assembleMeetingKit({ brokerageId: B1, actorUserId: U_A1, actorUserType: "agent", runId: RUN1 }, { client: m, now: NOW, origin: ORIGIN }))
const FULL_KEYS = ["property_story", "cma_explanation", "local_market", "comparable_sales", "marketing_plan", "selling_process", "net_sheet", "agent_team", "next_steps"]
const BOOK_CHAPTERS = ["What you told us", "Your home's story", "Your prep plan, from your answers", "Your market in numbers", "How buyers will find your home"]

async function main() {
  console.log(`wave159-y1a guard — root ${ROOT}`)
  let kit: any = null, deck: any = null, order: any = null, pp: any = null, ap: any = null
  try { kit = await quiet(() => load("lib/listing-presentation/meeting-kit.ts")); deck = await load("lib/documents/presentation-deck.ts"); order = await load("lib/listing-presentation/box-kit-order.ts"); pp = await load("lib/listing-presentation/presell-policy.ts"); ap = await load("lib/documents/artifact-producer.ts") }
  catch (e) { console.log(`  · a product module did not load: ${(e as Error).message.slice(0, 200)}`) }

  // ═══ N01 NEGATIVE — no box kit for a buyer appointment ═════════════════════════════════════════════════════════════════
  section("G159-N01 · the box kit is a seller piece: a buyer appointment never reaches the provider")
  {
    const m = world({ answers: null })
    const policy = { ...pp.resolvePresellPolicy({}).policy, boxKit: pp.resolveBoxKitPolicy({ enabled: true, max_usd_per_kit: 60, provider_contract_ref: "contract-1" }) }
    const counted = () => { const calls: any[] = []; return { calls, provider: { key: "fixture_box_provider", contracted: true, quoteUsd: 42, ship: async (x: any) => { calls.push(x); return { ok: true as const, orderId: `ord-${calls.length}`, carrierReceipt: "CR-1", tracking: "TRK-1", chargedUsd: 41.5 } } } } }
    const ship = (appointmentId: string, contactId: string, p: any) => quiet(() => order.shipPrelistingBoxKit(m, { brokerageId: B1, contactId, appointmentId, policy, verifiedAddress: true, appointmentAt: APPT, now: NOW, provider: p.provider, qrDestination: pp.sellerDigitalPacketUrl(ORIGIN, PRES1) }))
    const buyerEv = counted(), buyerPres = counted(), seller = counted()
    const rb = await ship(EV_BUY, C_BUY, buyerEv).catch((e: Error) => ({ threw: e.message }))
    const rp = await ship(EV_BUYP, C_BUY, buyerPres).catch((e: Error) => ({ threw: e.message }))
    const shipRows = () => (m.tables.agent_action_ledger ?? []).filter((r) => r.action === "listing.prelisting_box_kit.ship")
    check("N01 NEGATIVE (red at base) — a buyer consultation booking (event kind) and a buyer consultation presentation on a booked appointment each reach the print provider ZERO times: no order, no ledger row, no expense, and the agent is told why",
      buyerEv.calls.length === 0 && buyerPres.calls.length === 0 && shipRows().length === 0 && (m.tables.business_expenses ?? []).length === 0 && /buyer consultation/i.test(String(rb?.agentNotice ?? "")) && /buyer consultation/i.test(String(rp?.agentNotice ?? "")),
      { buyerEvCalls: buyerEv.calls.length, buyerPresCalls: buyerPres.calls.length, rb: rb?.agentNotice ?? rb, rp: rp?.agentNotice ?? rp })
    const rs = await ship(EV1, C1, seller).catch((e: Error) => ({ threw: e.message }))
    check("N01 NEGATIVE [control] — the SAME door, policy and counted provider DO order once for the seller's listing appointment (the refusal is about the buyer, not a dead door)", seller.calls.length === 1 && rs?.mode === "ship" && shipRows().some((r) => r.subject_id === C1 || r.detail?.appointment_id === EV1),{ calls: seller.calls.length, mode: rs?.mode, reasons: rs?.reasons })
  }

  // ═══ A thin world (no seller answers at all) — the kit is assembled once ═════════════════════════════════════════════
  const thin = world({ answers: null })
  const thinKit = kit ? await assemble(kit, thin).catch((e: Error) => ({ ok: false, error: e.message })) : null
  const thinDeckAgent = docs(thin, "presentation_deck", PRES1).slice(-1)[0] ?? null
  const thinDeckSeller = docs(thin, "presentation_deck", SELLER_LINE).slice(-1)[0] ?? null
  const booklet = docs(thin, "leave_behind_booklet", PRES1).slice(-1)[0] ?? null
  const bookBytes = booklet ? bytesOf(thin, booklet) : null
  const bookText = bookBytes ? (await pageTexts(bookBytes)).join("\n").replace(/\s+/g, " ") : ""

  // ═══ N01 POSITIVE — the printed seller piece's QR opens the seller's digital plan ═════════════════════════════════════
  section("G159-N01 · the printed seller piece carries a tracked QR to the seller's access-controlled digital plan")
  {
    const rec = booklet?.metadata?.artifact ?? null
    const packet = pp?.sellerDigitalPacketUrl?.(ORIGIN, PRES1) ?? null
    const qrRow = (thin.tables.qr_codes ?? []).find((q) => q.slug === rec?.qr?.slug) ?? null
    const uris = bookBytes ? await linkUris(bookBytes) : []
    check("N01 POSITIVE (red at base) — the leave-behind booklet's code is a TRACKED code of this tenant (one row in qr_codes, minted by the one minter) whose target is the seller's digital plan for THIS presentation — the same address the box pieces use — and the printed link is that code's scan address",
      !!rec && !!packet && !!qrRow && qrRow.brokerage_id === B1 && qrRow.target_url === packet && rec.qr?.target_url === packet && uris.some((x) => x.includes(`slug=${qrRow.slug}`) || x === rec.qr?.scan_url),
      { target: rec?.qr?.target_url ?? null, packet, qrRow: qrRow ? { target_url: qrRow.target_url } : null, uris: uris.slice(0, 3) })
    check("N01 POSITIVE — the booklet is print-safe (verified bytes, fonts embedded, print_ready) and its caption says what a scan opens, not who the scanner is", rec?.print_ready === true && rec?.fonts_embedded === true && /Scan to open your home's plan online/.test(bookText), { print_ready: rec?.print_ready, caption: bookText.match(/Scan to open[^.]*\./)?.[0] ?? null })
    // Comments stripped, strings KEPT (the table name is a string literal).
    const keep = (f: string) => { const p = join(ROOT, f); return existsSync(p) ? stripComments(readFileSync(p, "utf8")) : "" }
    const QR_WRITE = /\.from\(\s*["']qr_codes["']\s*\)\s*\.\s*(insert|upsert)\s*\(/
    const mine = ["lib/listing-presentation/meeting-kit.ts", "lib/documents/presentation-deck.ts", "lib/listing-presentation/box-kit-order.ts"].map(keep).join("\n")
    check("N01 POSITIVE [one minter] — no second QR minter in this lane's files (no qr_codes insert/upsert); control: the same finder sees the one minter's insert in lib/marketing/tracked-qr.ts", !QR_WRITE.test(mine) && QR_WRITE.test(keep("lib/marketing/tracked-qr.ts")))
  }

  // ═══ N02 — intake is a bonus ═══════════════════════════════════════════════════════════════════════════════════════════
  section("G159-N02 · intake is a bonus: nothing waits on answers and nothing is shortened without them")
  {
    const agentSections = (thinDeckAgent?.metadata?.artifact?.detail?.sections ?? []) as Array<{ key: string }>
    const sellerSections = (thinDeckSeller?.metadata?.artifact?.detail?.sections ?? []) as Array<{ key: string }>
    const task = (thin.tables.tasks ?? []).find((t) => t.brokerage_id === B1) ?? null
    check("N02 POSITIVE (red at base) — with NO seller answers the kit still prints the deck in BOTH copies with all nine chapters of the full presentation, the booklet with every chapter, and the missing facts go to the agent as a non-blocking prep task",
      FULL_KEYS.every((k) => agentSections.some((s) => s.key === k)) && FULL_KEYS.every((k) => sellerSections.some((s) => s.key === k)) && BOOK_CHAPTERS.every((h) => bookText.includes(h)) && !!task,
      { kit: thinKit?.ok ?? thinKit, agentKeys: agentSections.map((s) => s.key), sellerKeys: sellerSections.map((s) => s.key), missingChapters: BOOK_CHAPTERS.filter((h) => !bookText.includes(h)), task: !!task })
    check("N02 NEGATIVE (red at base) — the thin booklet is NOT shortened: no 'Still to come' / 'shorter than it will be' page, and each chapter with no fact is a MARKED discussion item (nothing filled in to make up for it)",
      !!bookText && !/Still to come|shorter than it will be/i.test(bookText) && /To discuss at our meeting:/.test(bookText) && /nothing has been filled in/i.test(bookText),
      { sample: bookText.slice(0, 400) })
  }

  // ═══ N07 — the seller copy carries no seller figure ═════════════════════════════════════════════════════════════════════
  section("G159-N07 · net sheet by audience: the seller copy carries no seller figure; the agent copy keeps them")
  {
    const agentBytes = thinDeckAgent ? bytesOf(thin, thinDeckAgent) : null
    const sellerBytes = thinDeckSeller ? bytesOf(thin, thinDeckSeller) : null
    const agentText = agentBytes ? (await pageTexts(agentBytes)).join("\n") : ""
    const sellerText = sellerBytes ? (await pageTexts(sellerBytes)).join("\n") : ""
    const sellerRaw = sellerBytes ? await rawBytesText(sellerBytes) : ""
    const narration = ((thinDeckSeller?.metadata?.artifact?.detail?.sections ?? []) as Array<{ narrationSource: string }>).map((s) => s.narrationSource).join("\n")
    const hits = (t: string) => PRIVATE.filter((n) => mentionsFigure(t, figureRe(n)))
    check("N07 POSITIVE [control] — the figure finder sees what it must (figure-absence's own control), and the AGENT's meeting copy prints the private figures (value range, closing costs, proceeds)", figureFinderControl() && !!agentText && [MID, 5828, MID - 5828].every((n) => mentionsFigure(agentText, figureRe(n))), { agentHits: hits(agentText) })
    check("N07 NEGATIVE (red at base) — the SELLER copy exists and NONE of the 9 private figures is in its raw PDF bytes (inflated streams included), its extracted text or any section's narration text; it explains the net sheet instead (signed contract, lender's written payoff, state cost categories)",
      !!sellerBytes && !!narration && hits(sellerText).length === 0 && hits(sellerRaw).length === 0 && hits(narration).length === 0 && /signed purchase contract/.test(sellerText.replace(/\s+/g, " ")) && /written payoff statement/.test(sellerText.replace(/\s+/g, " ")) && /not the payoff/.test(narration),
      { seller: !!sellerBytes, textHits: hits(sellerText), rawHits: hits(sellerRaw), narrationHits: hits(narration) })
    // ONE county-specific estimate engine: exactly one definition of estimateClosingCosts in lib/ and app/ (comments stripped).
    const defs: string[] = []
    const walk = (dir: string) => { for (const e of readdirSync(join(ROOT, dir), { withFileTypes: true })) { const p = join(dir, e.name); if (e.isDirectory()) { if (e.name !== "node_modules") walk(p) } else if (/\.tsx?$/.test(e.name) && /function\s+estimateClosingCosts\b/.test(code(p))) defs.push(p) } }
    for (const d of ["lib", "app"]) if (existsSync(join(ROOT, d))) walk(d)
    check("N07 — ONE closing-cost estimate engine: exactly one definition of estimateClosingCosts (lib/offers/net-sheet-calc.ts); control: the census finds that one", defs.length === 1 && defs[0] === join("lib", "offers", "net-sheet-calc.ts"), defs)
  }

  // ═══ N03 — the approved deck, a late answer, an unsupported claim ═════════════════════════════════════════════════════
  section("G159-N03 · a late seller answer is a NEW, cited deck version; an old approval never covers it")
  {
    const get = (k: Record<string, string>) => deck?.getApprovedDeck ? quiet(() => deck.getApprovedDeck({ brokerageId: B1, ...k }, { client: thin })) : Promise.resolve({ ok: false, code: "absent_at_base" })
    const before = await get({ presentationId: PRES1 })
    const v1 = docs(thin, "presentation_deck", SELLER_LINE).slice(-1)[0] ?? null
    const appr = v1 && ap ? await quiet(() => ap.approveArtifact({ brokerageId: B1, documentId: v1.id, approverUserId: U_A1, approverUserType: "agent", expectSha256: v1.metadata?.artifact?.sha256 }, { client: thin, now: NOW })) : null
    const approved = await get({ appointmentId: EV1 })
    const v1Text = v1 ? (await pageTexts(bytesOf(thin, v1)!)).join(" ").replace(/\s+/g, " ") : ""
    // THE LATE ANSWER: the seller answers the roof question after the deck was approved.
    const lateAt = at(0, -1), roofYear = NOW.getUTCFullYear() - 1
    thin.tables.seller_intakes = [{ id: u("4", 1), brokerage_id: B1, contact_id: C1, calendar_event_id: EV1, listing_id: null, agent_user_id: U_A1, status: "answered", opened_door: "seller_self_booking", answers: { roof_year: ans(roofYear, lateAt) }, requests: [], deferred_at: null, created_at: lateAt }]
    if (kit) await assemble(kit, thin).catch(() => null)
    const versions = docs(thin, "presentation_deck", SELLER_LINE)
    const v2 = versions.slice(-1)[0] ?? null
    const story = ((v2?.metadata?.artifact?.detail?.sections ?? []) as Array<{ key: string; narrationSource: string }>).find((s) => s.key === "property_story")?.narrationSource ?? ""
    const after = await get({ presentationId: PRES1 })
    check("N03 POSITIVE (red at base) — approved by a person, the accessor returns the seller copy (version, sha256, approver, nine chapters); after the seller's LATE roof answer the kit stores a NEW version whose home story names the roof year and cites who said it and when",
      before?.ok === false && appr?.ok === true && approved?.ok === true && approved.version === 1 && approved.sha256 === v1?.metadata?.artifact?.sha256 && approved.approvedBy === U_A1 && approved.sections?.length === 9
        && versions.length === 2 && v2?.metadata?.artifact?.version === 2 && story.includes(String(roofYear)) && /you told us|seller/i.test(story),
      { before: before?.code, appr: appr?.ok ?? appr, approved: approved?.ok ? { v: approved.version, n: approved.sections.length } : approved, versions: versions.length, story: story.slice(0, 300) })
    check("N03 NEGATIVE (red at base) — the old approval does NOT cover the new version (the accessor refuses 'awaiting_approval', naming both versions), and the description's unsupported claims ('brand-new roof', 'renovated kitchen' — no seller answer or record at build) were never printed and are recorded as refused",
      after?.ok === false && after?.code === "awaiting_approval" && after?.approvedVersion === 1 && after?.awaitingVersion === 2 && !!v1Text && !/brand-new roof|renovated kitchen/i.test(v1Text)
        && ((v1?.metadata?.artifact?.rights?.refused ?? []) as string[]).some((r) => /brand-new roof/.test(r)),
      { after, v1Claims: /brand-new roof|renovated kitchen/i.test(v1Text), refused: v1?.metadata?.artifact?.rights?.refused })
    const buyer = await get({ presentationId: PRES_BUYP })
    check("N03 [fail closed] — the accessor answers a buyer consultation with a refusal (no seller deck), and a request naming two keys is refused", buyer?.ok === false && buyer?.code === "buyer_consultation" && (await get({ presentationId: PRES1, appointmentId: EV1 }))?.code === "bad_input", buyer)
  }

  check("NO NETWORK — no fetch and no model call was attempted", G.__Y.net.length === 0, G.__Y.net)
  const ok = failed === 0
  console.log(`\n${ok ? "WAVE159_Y1A_PASS" : "WAVE159_Y1A_FAIL"}`)
  if (fails.length) for (const f of fails) console.log(`  - ${f}`)
  console.log(`${passed} passed, ${failed} failed`)
  console.log(`BLIND SPOTS: the raw-byte search reads the file and every inflated stream as latin1 — the deck embeds a subset font, so glyph-coded text is
  searched through the extracted text (pdf-parse) instead; the anonymous-scan pricing rule of the plan page is 159K3's (wave159-k3 holds it), not re-driven
  here; the chain's own re-entry door (listing-appt-prep reenterBoxKitAfterApproval, lane Y1B) reaches this door's buyer refusal but is not driven here;
  the ONE-engine census is a source scan of lib/ and app/ (comments and strings stripped) beside the driven seller copy.`)
  process.exit(ok ? 0 : 1)
}
main().catch((e) => { console.log(`WAVE159_Y1A_FAIL — the proof itself threw: ${(e as Error)?.stack ?? e}`); console.log(`${passed} passed, ${failed + 1} failed`); process.exit(1) })
