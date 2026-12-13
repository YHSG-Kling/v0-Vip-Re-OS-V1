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
import { memSupabase, type MemClient } from "./in-memory-supabase"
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
G.__ZD2 = { mem: null as MemClient | null, net: [] as string[] }
const BY_SPEC: Record<string, string> = {
  "server-only": "export {}",
  "next/cache": "export function revalidatePath(){}; export function revalidateTag(){}; export function unstable_noStore(){}; export function unstable_cache(f){ return f }",
  "next/headers": "export async function headers(){ return new Map() }; export async function cookies(){ return { get(){}, getAll(){ return [] }, set(){}, delete(){} } }",
  "@/lib/supabase/service": "export function createServiceClient(){ return globalThis.__ZD2.mem }",
  "@/lib/supabase/server": "export async function createClient(){ return globalThis.__ZD2.mem }",
  "@/lib/ai/models": "export const generateTextRouted = async () => { globalThis.__ZD2.net.push('ai'); return { text: '' } }; export const generateText = async () => { globalThis.__ZD2.net.push('ai'); return { text: '' } }",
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
    const run = (facts: Record<string, unknown>, o: any[] = [obs("fp_inbound_stated", "relocation", "reported")]) => {
      const reading = od.readOpportunities(o, { now: NOW })
      const menu = od.opportunityMenu(reading, { personIdentified: true, outreachPermitted: true, autonomy: "autonomous", paidResearchAffordable: null })
      const moment = mm.buildMovingMoment(reading, o, { subjectIsPerson: true, consent: { checked: true, allowed: true }, ...facts }, { now: NOW })
      return mm.readinessPlays(moment, menu, reading, { persona: (facts as any).persona ?? null })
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

  // ═══ no side effects ══════════════════════════════════════════════════════════════════════════════════════════════════════
  section("no network, no model, no provider")
  check("nothing reached the network or a model during the proof", G.__ZD2.net.length === 0, G.__ZD2.net)

  console.log(`\n${failed === 0 ? "WAVE159_ZD2_PASS" : "WAVE159_ZD2_FAIL"}`)
  if (fails.length) console.log(`failed:\n  - ${fails.join("\n  - ")}`)
  console.log(`${passed} passed, ${failed} failed`)
  console.log(`BLIND SPOTS:
  - SIMULATED only: no D-ID, ElevenLabs or Simli call; receipts are proven as the PLAN each door books against (speechReceiptPlan), and the
    live doors' own bookings are covered by test:wave157-g / test:wave158-g / test:wave159-m, not re-driven here.
  - The figure screen matches figures written in digits (commas, k / M / thousand); a figure SPELLED OUT in words ("four hundred
    thirty-two thousand") is not caught.
  - section-render and sendSectionEmail are proven wired by stripped source (their full doors need the clip pipeline); the plan page's
    screen is driven for real over the in-memory database.
  - Z14 fit is an estimate (0.5 em body / 0.46 em display glyph); the PNG renders in the lane report are the visual check.
  - RA09 seller-context chapter ORDER, recommendations and the recap's buyer next step (P16), RA10 and Z17 are NOT proven here.`)
  process.exit(failed === 0 ? 0 : 1)
}

main().catch((e) => { console.error(e); console.log("WAVE159_ZD2_FAIL"); console.log(`${passed} passed, ${failed + 1} failed`); process.exit(1) })
