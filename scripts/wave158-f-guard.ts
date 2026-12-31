#!/usr/bin/env tsx
/**
 * scripts/wave158-f-guard.ts — wave 158, lane 158F. ACCURATE MONEY: NO ARBITRARY COMMISSION, NO INVENTED CLOSING COST, DRIVEN.
 *
 * Owner ruling (2026-12-03, verbatim): "commission rate should only be for an example."
 * Acceptance cases: T19 "no print invents a client price or commission"; T20 "missing settlement data never appears as zero".
 * Wave 157 items: §9 #4 (invented closing costs; a model writing deductions), §9 #16 (closing-statement doc types), App. F C10.
 *
 * What runs is the PRODUCT: the typed calculator (lib/offers/net-sheet-calc.ts), the listing presentation's net sheet
 * (lib/workflow/intelligence/listing-presentation-builder.ts computeNetSheet), the meeting kit's printed net sheet
 * (lib/listing-presentation/meeting-kit.ts netSheetInput), the deck renderer (lib/documents/artifact-pdf.ts renderPresentationPdf),
 * the seller equity estimate, and three "use server" doors on the in-memory client with a signed-in seat each:
 * generateSellerNetSheet, calculateSellerNet and calculateNetSheet. Model and ledger seams are COUNTED stubs.
 *   §A  T19 — commission: example only if typed, labelled as the named person's example, never "brokerage fee"; a signed split
 *       wins and the contradiction is surfaced; unsupported input refused; the house default is never read; prices are the CMA's
 *       own low / mid / high, never a multiplier; no model writes the sheet; seats that see no financials are refused.
 *   §B  T20 — missing is not zero: a not-provided figure has NO amount (the type and the value); every total is labelled
 *       "BEFORE …"; the print says "not provided", never "$0"; a chart never mixes commission bases; statute rows carry citation,
 *       effective date and the counsel / owner flag; Miami-Dade excluded; attorney-closing states ask for the attorney's fee;
 *       a figure for another state is refused; the portal equity estimate no longer prices 0.5% / 1%.
 *   §C  #16 — one closing-statement doc_type vocabulary; no reader keeps its own list.
 *   §D  no invented literal in the producers (stripped source, with positive controls).
 *
 * RED AT BASE: W158F_ROOT=<base tree> runs the same checks against the pre-wave tree.
 * BLIND SPOTS: printed at the end.
 */
import { existsSync, readFileSync, statSync } from "node:fs"
import { join } from "node:path"
import { pathToFileURL } from "node:url"
import { registerHooks } from "node:module"
import { randomUUID } from "node:crypto"
import { stripComments, blankStrings } from "./strip-comments"
import { mentionsFigure, figureFinderControl } from "./figure-absence"
import { memSupabase, type MemClient, type Row } from "./in-memory-supabase"
import { SCHEMA_SNAPSHOT } from "./schema-snapshot"

const ROOT = process.env.W158F_ROOT || process.cwd()
let passed = 0, failed = 0
const fails: string[] = []
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; console.log(`  ✓ ${name}`) } else { failed++; fails.push(name); console.log(`  ✗ ${name}${detail !== undefined ? `\n      ${JSON.stringify(detail)?.slice(0, 600)}` : ""}`) }
}
const section = (s: string) => console.log(`\n═══ ${s} ═══`)
const raw = (f: string) => { const p = join(ROOT, f); return existsSync(p) ? readFileSync(p, "utf8") : "" }
/** Run a check body that may throw on an older tree; a throw is a FAIL with its message, never a crash of the guard. */
function attempt<T>(fn: () => T): T | { __threw: string } { try { return fn() } catch (e) { return { __threw: (e as Error)?.message ?? String(e) } } }
const threw = (v: unknown): v is { __threw: string } => !!v && typeof v === "object" && "__threw" in (v as object)

// ── ids (random; no assertion reads their digits — figures are asserted through mentionsFigure) ──────────────────────────
const id = () => randomUUID()
const B1 = id(), B2 = id()
const U_AGENT = id(), U_BROKER = id(), U_CONTACT = id(), U_VENDOR = id(), U_X = id()
const A_AGENT = id()
const L_SIGNED = id(), L_DRAFT = id(), L_NONE = id()
const O_SIGNED = id(), O_NONE = id()
const TX1 = id()
// follow-up: a listing whose EXECUTED agreement states a TOTAL rate (it carries the buyer-broker share) and a deal on it.
const L_TOTAL = id(), TX2 = id(), CMA_ROW = id()
// WAVE 159 (159D, R2E census): the draft listing's seller contact — saveNetSheet now derives the contact from the listing and
// refuses one that is not its seller, and admits only the listing's agent (or a seat with reach).
const C_SELL = id()

// ── seams (installed BEFORE any product module loads) ────────────────────────────────────────────────────────────────────
const G = globalThis as any
G.__F = { mem: null as MemClient | null, seat: null as string | null, model: 0, ledger: 0, houseTermsRead: 0 }
G.__F.cookie = () => {
  const m = G.__F.mem as MemClient
  return Object.assign(m, { auth: { getUser: async () => ({ data: { user: G.__F.seat ? { id: G.__F.seat, email: "seat@example.test", user_metadata: {} } : null }, error: null }) } })
}
G.__F.ctx = () => {
  const m = G.__F.mem as MemClient
  const user = G.__F.seat ? (m.tables.users ?? []).find((r: Row) => r.id === G.__F.seat) : null
  const agent = user ? (m.tables.agents ?? []).find((a: Row) => a.user_id === user.id) : null
  return user
    ? { isAuthenticated: true, userId: user.id, agentId: agent?.id ?? null, brokerageId: user.brokerage_id, userType: user.user_type, role: user.user_type, isImpersonating: false }
    : { isAuthenticated: false, userId: "", agentId: null, brokerageId: null, userType: "", role: "", isImpersonating: false }
}
// The brokerage's DEFAULT structure — a house rate. Counted: no net-sheet door may read it as a seller's term any more.
G.__F.structure = async () => { G.__F.houseTermsRead++; return { grossRateDecimal: 0.06, resolvedFrom: "brokerage_default", resolvedGrossRateDecimal: 0.06 } }
const MODEL = "globalThis.__F.model++"
const BY_SPEC: Record<string, string> = {
  "server-only": "export {}",
  "next/cache": "export function revalidatePath(){}; export function revalidateTag(){}; export function unstable_noStore(){}; export function unstable_cache(f){ return f }",
  "next/headers": "export async function headers(){ return new Map() }; export async function cookies(){ return { get(){}, getAll(){ return [] }, set(){}, delete(){} } }",
  "@/lib/supabase/server": "export async function createClient(){ return globalThis.__F.cookie() }",
  "@/lib/supabase/service": "export function createServiceClient(){ return globalThis.__F.mem }",
  "@/lib/identity": "export const getAgentContext = async () => globalThis.__F.ctx()",
  "@/lib/identity/get-agent-context": "export const getAgentContext = async () => globalThis.__F.ctx()",
  "@/lib/kernel/action-ledger": "export async function ledgerSessionAction(_c, run){ globalThis.__F.ledger++; return run() }; export async function withActionLedger(_c, run){ globalThis.__F.ledger++; return run() }; export async function ledgerToolCall(_c, run){ return run() }; export function governanceRecord(){ return {} }; export async function recordNonAction(){ return null }",
  "@/lib/brokerage/get-default-commission-structure": "export async function getDefaultCommissionStructure(b){ return globalThis.__F.structure(b) }",
  "@/lib/ai/generate": `export async function generateAIJSON(){ ${MODEL}; return {} }; export function bookedGenerateObject(){ return async () => { ${MODEL}; return { object: {} } } }; export function bookedGenerateText(){ return async () => { ${MODEL}; return { text: '' } } }`,
  "@/lib/ai/resolve-model": "export function resolveModel(m){ return m }",
  "@/lib/ai/models": [
    `export async function generateTextRouted(){ ${MODEL}; return { text: '' } }; export async function generateObjectRouted(){ ${MODEL}; return { object: {} } }`,
    `export async function streamTextRouted(){ ${MODEL}; throw new Error('model seam') }; export async function generateSimpleText(){ ${MODEL}; return '' }; export async function generatePublicContent(){ ${MODEL}; return '' }; export async function generateOutboundMessage(){ ${MODEL}; return '' }; export async function generateAIResponse(){ ${MODEL}; return { content: '' } }`,
    "export function selectModelForTask(){ return { model: 'seam', provider: 'seam' } }; export function modelIdentityFor(){ return null }; export const AI_TASK_ROUTING = {}; export class AIFairUseError extends Error {}",
  ].join("\n"),
  "@/lib/listing-presentation/generate-ai-presentation": `export async function generateAiListingPresentation(){ ${MODEL}; return { success: false } }`,
  "@/lib/usage": "export async function incrementUsage(){ return null }",
  "@/app/actions/lead-signal-ingest": "export async function ingestOfferLostSignalAction(){ return null }",
  "@/lib/kernel/lifecycle": "export const transitionLifecycle = async () => ({ success: true })",
  "@/lib/kernel/emit": "export const emitKernelEvent = async () => ({ inserted: true }); export const asWriteResult = () => ({ error: null })",
}
const dataUrl = (code: string) => `data:text/javascript,${encodeURIComponent(code)}`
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
    return aliased ? { url: pathToFileURL(aliased).href, shortCircuit: true } : next(spec, ctx)
  },
})
const quiet = async (fn: () => Promise<any>): Promise<any> => {
  const w = console.warn, e = console.error, l = console.log
  console.warn = () => {}; console.error = () => {}; console.log = () => {}
  try { return await fn() } finally { console.warn = w; console.error = e; console.log = l }
}
const tryLoad = async (p: string): Promise<any> => {
  if (!existsSync(join(ROOT, p))) { console.log(`  · ${p} is absent in this tree`); return {} }
  try { return await quiet(() => import(pathToFileURL(join(ROOT, p)).href)) } catch (e) { console.log(`  · ${p} could not be loaded here: ${(e as Error)?.message?.slice(0, 200)}`); return {} }
}
async function drive(fn: () => Promise<any>): Promise<{ r: any; threw: string | null }> {
  try { return { r: await quiet(fn), threw: null } } catch (e) { return { r: undefined, threw: (e as Error)?.message ?? String(e) } }
}

// ── the tenant ───────────────────────────────────────────────────────────────────────────────────────────────────────────
// Dates are inert labels on rows (fully_executed_at present / absent); no assertion compares one with the clock.
const EXECUTED = "2026-01-05T00:00:00Z"
function world(): MemClient {
  return memSupabase({
    users: [
      { id: U_AGENT, brokerage_id: B1, user_type: "agent", platform_role: null, team_id: null },
      { id: U_BROKER, brokerage_id: B1, user_type: "broker", platform_role: null, team_id: null },
      { id: U_CONTACT, brokerage_id: B1, user_type: "contact", platform_role: null, team_id: null },
      { id: U_VENDOR, brokerage_id: B1, user_type: "vendor", platform_role: null, team_id: null },
      { id: U_X, brokerage_id: B2, user_type: "agent", platform_role: null, team_id: null },
    ],
    agents: [{ id: A_AGENT, user_id: U_AGENT, brokerage_id: B1, team_id: null }],
    brokerages: [{ id: B1, state: "FL" }, { id: B2, state: "TX" }],
    listings: [
      { id: L_SIGNED, brokerage_id: B1, state: "FL", commission_rate: 6 },
      { id: L_DRAFT, brokerage_id: B1, state: "FL", commission_rate: 6, agent_id: A_AGENT, seller_contact_id: C_SELL },
      { id: L_NONE, brokerage_id: B1, state: "TX", commission_rate: null },
      { id: L_TOTAL, brokerage_id: B1, state: "FL", commission_rate: null },
    ],
    listing_agreements: [
      { id: id(), brokerage_id: B1, listing_id: L_SIGNED, listing_commission_rate: 2.5, buyer_commission_rate: null, total_commission_rate: null, commission_is_flat_fee: false, commission_flat_amount: null, fully_executed_at: EXECUTED, created_at: EXECUTED },
      // A DRAFT that names 6% — never executed, so it is not the seller's agreed term.
      { id: id(), brokerage_id: B1, listing_id: L_DRAFT, listing_commission_rate: 6, buyer_commission_rate: null, total_commission_rate: null, commission_is_flat_fee: false, commission_flat_amount: null, fully_executed_at: null, created_at: EXECUTED },
      { id: id(), brokerage_id: B1, listing_id: L_TOTAL, listing_commission_rate: null, buyer_commission_rate: null, total_commission_rate: 5, commission_is_flat_fee: false, commission_flat_amount: null, fully_executed_at: EXECUTED, created_at: EXECUTED },
    ],
    cma_reports: [{ id: CMA_ROW, brokerage_id: B1, listing_id: L_DRAFT, recommended_price: CMA.mid, price_range_low: CMA.low, price_range_high: CMA.high, created_at: EXECUTED }],
    net_sheet_calculations: [], activities: [], contacts: [{ id: C_SELL, brokerage_id: B1 }],
    offers: [
      { id: O_SIGNED, brokerage_id: B1, listing_id: L_SIGNED, offer_price: 500000, status: "pending" },
      { id: O_NONE, brokerage_id: B1, listing_id: L_NONE, offer_price: 500000, status: "pending" },
    ],
    transactions: [
      { id: TX1, brokerage_id: B1, agent_id: A_AGENT, listing_id: L_SIGNED, purchase_price: 500000, status: "active", stage: "UNDER_CONTRACT" },
      { id: TX2, brokerage_id: B1, agent_id: A_AGENT, listing_id: L_TOTAL, purchase_price: 500000, status: "active", stage: "UNDER_CONTRACT" },
    ],
    commission_structures: [], agent_commission_profiles: [], user_role_assignments: [], transaction_assignments: [], transaction_coordinators: [],
  }, { uuidIds: true, stampCreatedAt: true })
}
function fresh(seat: string | null) { G.__F.mem = world(); G.__F.seat = seat; G.__F.model = 0; G.__F.ledger = 0; G.__F.houseTermsRead = 0 }

const CMA = { low: 584_000, mid: 612_000, high: 641_000 }
const BRAND = { brokerageName: "Harbor Realty", agentName: "Dana Agent", primaryColor: "#0a5a7a" }
const DOLLAR_ZERO = /\$0(?![\d,.])/
const text = (v: unknown) => JSON.stringify(v ?? null)

async function main() {
  console.log(`wave158-f-guard — tree: ${ROOT}`)
  const NS = await tryLoad("lib/offers/net-sheet-calc.ts")
  const LPB = await tryLoad("lib/workflow/intelligence/listing-presentation-builder.ts")
  const KIT = await tryLoad("lib/listing-presentation/meeting-kit.ts")
  const PDF = await tryLoad("lib/documents/artifact-pdf.ts")
  const EQ = await tryLoad("lib/seller-equity/equity-estimate.ts")
  const CDA = await tryLoad("lib/transactions/cda-closing-policy.ts")

  check("figure finder controls (scripts/figure-absence.ts): it sees a figure in the data and is blind to minted ids / times", figureFinderControl())
  check("…the $0 finder sees a planted \"$0\" and not \"$0.50\" or \"$05\" (POSITIVE CONTROL)", DOLLAR_ZERO.test("Commission: $0") && !DOLLAR_ZERO.test("fee $0.50") && !DOLLAR_ZERO.test("$05"))

  // ═══ §A T19 ═══
  section("§A T19 — no print invents a client price or commission")
  const term = (pct: number | null, by: string | null) => attempt(() => LPB.resolveNetSheetCommission(pct, by))
  const rowsFor = (t: unknown) => attempt(() => LPB.computeNetSheet(CMA, "FL", t))
  const exampleTerm = term(6, "Dana Agent"), noTerm = term(null, "Dana Agent")
  const exRows = rowsFor(exampleTerm) as any, noRows = rowsFor(noTerm) as any
  const exOk = Array.isArray(exRows) && exRows.length === 3, noOk = Array.isArray(noRows) && noRows.length === 3

  check("T19 POSITIVE — the presentation's three options are priced at the CMA's own low / mid / high (584,000 / 612,000 / 641,000)",
    noOk && noRows.map((r: any) => r.listPrice).join(",") === "584000,612000,641000", threw(noRows) ? noRows : noOk ? noRows.map((r: any) => r.listPrice) : noRows)
  check("T19 NEGATIVE — no option is priced as a multiplier of the mid (612,000 × 0.92 = 563,040; × 1.08 = 660,960 appear nowhere)",
    noOk && !mentionsFigure(text(noRows), "563040") && !mentionsFigure(text(noRows), "660960") && mentionsFigure(text(noRows), "612000"), noOk ? noRows.map((r: any) => r.listPrice) : noRows)
  const lpbSrc = stripComments(raw("lib/workflow/intelligence/listing-presentation-builder.ts"))
  check("T19 NEGATIVE — the builder's stripped source carries no 0.92 / 1.08 price multiplier and no brokerage-terms reader",
    lpbSrc.length > 0 && !/\*\s*0\.92\b|\*\s*1\.08\b/.test(lpbSrc) && !/agreedCommissionOnFile|getDefaultCommissionStructure/.test(lpbSrc))
  check("…POSITIVE CONTROL: the same scan sees a planted `mid * 0.92` and `getDefaultCommissionStructure(` in code, not in a comment",
    /\*\s*0\.92\b/.test(stripComments("const low = mid * 0.92")) && !/\*\s*0\.92\b/.test(stripComments("// const low = mid * 0.92")) && /getDefaultCommissionStructure/.test(stripComments("await getDefaultCommissionStructure(b)")))
  check("T19 NEGATIVE — nobody typed a rate: no commission is priced (null on every option), and no rate appears in its label",
    noOk && noRows.every((r: any) => r.estimatedCommission === null) && noRows.every((r: any) => !/\d\s*%/.test(String(r.commissionLabel ?? ""))), noOk ? noRows[1] : noRows)
  check("T19 POSITIVE — a rate a named person typed is priced only as THAT person's example (6% of 612,000 = 36,720)",
    exOk && exRows[1].estimatedCommission === 36720 && exRows[1].commissionLabel === "6% — an example Dana Agent entered, not an agreed rate", exOk ? exRows[1] : exRows)
  check("T19 NEGATIVE — the example is never called a brokerage fee and never reads as the agreed rate",
    exOk && exRows.every((r: any) => !/brokerage fee/i.test(String(r.commissionLabel)) && /not an agreed rate/.test(String(r.commissionLabel))), exOk ? exRows[1].commissionLabel : exRows)

  const R = (a: unknown) => attempt(() => NS.resolveSellerCommissionTerm(a))
  const bad = [R({ signed: null, enteredPct: 150 }), R({ signed: null, enteredPct: -2 }), R({ signed: null, enteredPct: Number.NaN }), R({ signed: null, enteredAmount: -500 })] as any[]
  const good = R({ signed: null, enteredPct: 2.5, enteredBy: "Dana Agent" }) as any
  check("T19 NEGATIVE — unsupported input (150%, −2%, NaN, −$500) is refused with a reason and never priced",
    bad.every((t) => !threw(t) && t?.basis === "not_provided" && typeof t.refusal === "string" && t.refusal.length > 0), bad)
  check("…POSITIVE CONTROL: a supported 2.5% is accepted as an example", !threw(good) && good?.basis === "scenario_not_agreed" && good.ratePct === 2.5, good)
  const signed = R({ signed: { ratePct: 2.75, flatAmount: null, label: "Listing 2.75% per listing agreement" }, enteredPct: 6, enteredBy: "Dana Agent" }) as any
  check("T19 POSITIVE — a signed split that contradicts the typed figure WINS and the contradiction is surfaced (2.75% signed vs 6% typed)",
    !threw(signed) && signed?.basis === "signed_agreement" && signed.ratePct === 2.75 && /6%/.test(String(signed.contradiction)) && /2\.75%/.test(String(signed.contradiction)), signed)
  const signedSame = R({ signed: { ratePct: 2.75, flatAmount: null, label: "Listing 2.75% per listing agreement" }, enteredPct: 2.75 }) as any
  check("…POSITIVE CONTROL: a typed figure that agrees with the signed split raises no contradiction", !threw(signedSame) && signedSame?.basis === "signed_agreement" && signedSame.contradiction === null, signedSame)

  // ── THE SIGNED AGREEMENT'S NEGOTIATED CONCESSION (PR #52 review, 2026-12-03) ──────────────────────────────────────────────────
  // The executed-agreement column list named the five rate / fee columns only, so every door that read through it priced the FULL
  // commission on an agreement that grants a discount. These drive the real reader and the real producer on a row shaped like the
  // live table, with and without the concession columns.
  const EXEC = { listing_commission_rate: null, buyer_commission_rate: null, total_commission_rate: 5, commission_is_flat_fee: false, commission_flat_amount: null, fully_executed_at: "2026-11-20T15:00:00Z" }
  const signedFrom = (row: unknown, price = 500000) => attempt(() => NS.signedCommissionFromAgreement(row, price)) as any
  const commissionAt = (signedTerm: unknown, prices: number[]) => {
    const sheet = attempt(() => NS.buildSellerNetOptions({ prices: prices.map((price, i) => ({ pricePoint: (["conservative", "target", "aspirational"] as const)[i] ?? "target", price, source: "a test price" })), state: "TX", commission: NS.resolveSellerCommissionTerm({ signed: signedTerm }) })) as any
    return { amounts: (sheet?.options ?? []).map((o: any) => o.lines.find((l: any) => l.key === "commission")?.figure?.amount ?? null), refusals: (sheet?.refusals ?? []) as string[], sheet }
  }
  const cols = String(NS.EXECUTED_AGREEMENT_COLUMNS ?? "").split(",").map((c: string) => c.trim()).filter(Boolean)
  const CONCESSION_COLS = ["has_commission_adjustment", "adjustment_type", "adjustment_value", "adjustment_value_type"]
  const live = new Set(SCHEMA_SNAPSHOT.listing_agreements ?? [])
  check("CONCESSION LIST — the one executed-agreement column list names all four concession columns, and every column it names exists on the live listing_agreements (an absent one refuses the whole read)",
    CONCESSION_COLS.every((c) => cols.includes(c)) && cols.length >= 9 && live.size > 0 && cols.every((c: string) => live.has(c)), { cols, absent: cols.filter((c: string) => !live.has(c)) })
  const pctOff = signedFrom({ ...EXEC, has_commission_adjustment: true, adjustment_type: "military", adjustment_value: 1, adjustment_value_type: "percent" })
  const pctSheet = commissionAt(pctOff, [500000])
  check("CONCESSION POSITIVE (percent) — 5% signed less a 1% military concession prices 4%: $20,000 on $500,000, the label says what came off, nothing is left to refuse",
    !threw(pctOff) && pctOff?.ratePct === 4 && /less 1% military concession/.test(String(pctOff.label)) && pctOff.lessFlat === null && pctOff.concessionNote === null && pctSheet.amounts[0] === 20000 && pctSheet.refusals.length === 0, { pctOff, pctSheet: pctSheet.amounts })
  const oldRead = signedFrom({ ...EXEC })
  check("CONCESSION NEGATIVE CONTROL (the old read) — the same agreement read WITHOUT the concession columns prices the full 5% ($25,000): the $5,000 this list used to drop",
    !threw(oldRead) && oldRead?.ratePct === 5 && commissionAt(oldRead, [500000]).amounts[0] === 25000, oldRead)
  const flatOff = signedFrom({ ...EXEC, has_commission_adjustment: true, adjustment_type: "repeat_client", adjustment_value: 2000, adjustment_value_type: "flat" })
  const flatSheet = commissionAt(flatOff, [450000, 500000, 550000])
  check("CONCESSION POSITIVE (dollars) — $2,000 off comes off EXACTLY at each price (20,500 / 23,000 / 25,500), never as a rate worked out at one price and stretched (4.6% of 450,000 would be 20,700)",
    !threw(flatOff) && flatOff?.ratePct === 4.6 && flatOff.lessFlat?.amount === 2000 && flatOff.lessFlat?.ratePctBefore === 5 && JSON.stringify(flatSheet.amounts) === JSON.stringify([20500, 23000, 25500]) && /less \$2,000 repeat client concession/.test(String(flatOff.label)), { flatOff, amounts: flatSheet.amounts })
  const hugeOff = commissionAt(signedFrom({ ...EXEC, has_commission_adjustment: true, adjustment_value: 999999, adjustment_value_type: "flat" }), [500000])
  check("CONCESSION NEGATIVE (floor) — a dollar concession larger than the commission zeroes it; it never pays the seller", hugeOff.amounts[0] === 0, hugeOff.amounts)
  const noUnit = signedFrom({ ...EXEC, has_commission_adjustment: true, adjustment_type: "military", adjustment_value: 1, adjustment_value_type: null })
  const noUnitSheet = commissionAt(noUnit, [500000])
  check("CONCESSION NEGATIVE (no unit) — a recorded concession with no unit is NOT guessed and NOT silent: the full $25,000 is printed, its label says BEFORE a recorded concession, and the sheet's refusals say why",
    !threw(noUnit) && noUnit?.ratePct === 5 && /BEFORE a recorded concession that could not be priced/.test(String(noUnit.label)) && typeof noUnit.concessionNote === "string" && /percent or dollars/.test(noUnit.concessionNote) && noUnitSheet.amounts[0] === 25000 && noUnitSheet.refusals.some((r) => /could not be priced/.test(r)), { noUnit, refusals: noUnitSheet.refusals })
  const flatFeeOff = signedFrom({ ...EXEC, total_commission_rate: null, commission_is_flat_fee: true, commission_flat_amount: 9000, has_commission_adjustment: true, adjustment_value: 500, adjustment_value_type: "flat" })
  check("CONCESSION NEGATIVE (flat-fee agreement) — a concession against a flat fee is not computed here: the $9,000 fee is printed and said to be BEFORE it",
    !threw(flatFeeOff) && flatFeeOff?.flatAmount === 9000 && flatFeeOff.ratePct === null && /BEFORE a recorded concession/.test(String(flatFeeOff.label)) && /flat fee/.test(String(flatFeeOff.concessionNote)), flatFeeOff)
  check("CONCESSION NEGATIVE (not executed) — a draft agreement is not a signed term, with or without a concession on it", signedFrom({ ...EXEC, fully_executed_at: null, has_commission_adjustment: true, adjustment_value: 1, adjustment_value_type: "percent" }) === null)
  // A concession's amount is never read without its unit: any agreement select that names one names the other (stripped source).
  const AG_READERS = ["app/actions/seller-cma.ts", "app/actions/portal-seller.ts", "lib/kernel/offer-net-sheet.ts", "lib/workflow/intelligence/multi-offer-matrix.ts", "lib/offers/net-sheet-calc.ts"]
  const selectLiterals = (f: string) => [...stripComments(raw(f)).matchAll(/"([^"\n]*\badjustment_value\b[^"\n]*)"/g)].map((m) => m[1]).filter((lit) => /listing_commission_rate/.test(lit))
  const lits = AG_READERS.flatMap((f) => selectLiterals(f).map((lit) => ({ f, lit })))
  check(`CONCESSION WIRING — every agreement select that reads the concession's amount reads its unit too (${lits.length} column lists in ${AG_READERS.length} files; stripped source)`,
    lits.length >= 5 && lits.every((x) => /\badjustment_value_type\b/.test(x.lit) && /\bhas_commission_adjustment\b/.test(x.lit)), lits.filter((x) => !/\badjustment_value_type\b/.test(x.lit)).map((x) => x.f))
  check("…POSITIVE CONTROL: the same scan sees a column list that reads the amount without its unit, and ignores one in a comment",
    [...stripComments('x.select("listing_commission_rate, adjustment_value, adjustment_notes")').matchAll(/"([^"\n]*\badjustment_value\b[^"\n]*)"/g)].some((m) => !/\badjustment_value_type\b/.test(m[1])) && [...stripComments('// x.select("listing_commission_rate, adjustment_value")').matchAll(/"([^"\n]*\badjustment_value\b[^"\n]*)"/g)].length === 0)
  const DOORS7 = ["app/actions/ai-listing-presentation.ts", "app/actions/seller-offers.ts", "app/actions/seller-cma.ts", "app/actions/cma-presentation/net-sheet-calculator.ts", "lib/calculators/agreed-commission.ts", "app/crm/contacts/[contactId]/offers/[offerId]/page.tsx"]
  check(`CONCESSION WIRING — the ${DOORS7.length} doors that read an executed agreement for a seller net all select through the ONE column list (stripped source), and the calculators door hands the dollar concession and the note on`,
    DOORS7.every((f) => { const c = stripComments(raw(f)); return /signedCommissionFromAgreement\(/.test(c) && /\.select\(\s*`?\$?\{?EXECUTED_AGREEMENT_COLUMNS/.test(c) }) && /lessFlat: signed\.lessFlat, concessionNote: signed\.concessionNote/.test(stripComments(raw("lib/calculators/agreed-commission.ts"))),
    DOORS7.filter((f) => !/\.select\(\s*`?\$?\{?EXECUTED_AGREEMENT_COLUMNS/.test(stripComments(raw(f)))))

  // The printed net sheet (meeting kit) — the coordinator's defect 2: the rate and who typed it survive to print, or nothing prints.
  const facts = (rows: unknown) => ({ brokerageId: B1, runId: null, presentation: { net_sheet: rows, cma_mid_value: CMA.mid, cma_low_value: CMA.low, cma_high_value: CMA.high, state: "FL", property_address: "12 Elm St" }, principalUserId: U_AGENT, contactName: "Pat Seller", appointment: { at: null, zone: "UTC", zoneSource: "fallback_utc", status: null, calendarEventId: null }, cma: { report: null, comps: [], notes: [], engineError: null }, packet: null, upgrades: [], channels: { social: [], idxConnected: false, publicSlug: null }, property: { beds: null, baths: null, sqft: null, yearBuilt: null, sourceNote: null, isEstimate: null, source: null } })
  const printEx = attempt(() => KIT.netSheetInput(facts(exRows), BRAND)) as any
  const printNo = attempt(() => KIT.netSheetInput(facts(noRows), BRAND)) as any
  const exText = printEx?.ok ? text(printEx.input.slides) : "", noText = printNo?.ok ? text(printNo.input.slides) : ""
  check("T19 PRINT POSITIVE — the printed net sheet keeps the typed rate AND who typed it (\"6% — an example Dana Agent entered, not an agreed rate\")",
    !!printEx?.ok && exText.includes("6% — an example Dana Agent entered, not an agreed rate"), threw(printEx) ? printEx : printEx?.reason ?? exText.slice(0, 400))
  check("T19 PRINT NEGATIVE — with nothing typed, the print carries no commission rate and no commission amount (36,720 / 30,600 nowhere)",
    !!printNo?.ok && !/\b\d(?:\.\d+)?%\s*(?:—|on file|commission)/i.test(noText) && !mentionsFigure(noText, "36,720") && !mentionsFigure(noText, "30,600"), threw(printNo) ? printNo : printNo?.reason ?? noText.slice(0, 400))

  // The doors.
  const AIP = await tryLoad("app/actions/ai-listing-presentation.ts")
  fresh(U_AGENT)
  const dSigned = await drive(() => AIP.generateSellerNetSheet({ listingId: L_SIGNED, salePrice: 500000, state: "FL" }))
  const commLine = (r: any) => r?.netSheet?.options?.[0]?.lines?.find((l: any) => l.key === "commission")?.figure
  check("T19 DOOR POSITIVE — generateSellerNetSheet prices the listing's EXECUTED agreement (2.5% of 500,000 = 12,500), sourced to the agreement",
    dSigned.r?.success === true && commLine(dSigned.r)?.status === "provided" && commLine(dSigned.r)?.amount === 12500 && commLine(dSigned.r)?.source?.kind === "document", dSigned.r ?? dSigned.threw)
  fresh(U_AGENT)
  const dDraft = await drive(() => AIP.generateSellerNetSheet({ listingId: L_DRAFT, salePrice: 500000, state: "FL" }))
  check("T19 DOOR NEGATIVE — a DRAFT agreement's 6% (never executed) is not priced: the commission is not provided (no 30,000)",
    dDraft.r?.success === true && commLine(dDraft.r)?.status === "not_provided" && !("amount" in (commLine(dDraft.r) ?? {})) && !mentionsFigure(text(dDraft.r), "30000"), dDraft.r ?? dDraft.threw)
  check("T19 DOOR NEGATIVE — both sheets were produced with NO model call, and the brokerage's house structure was never read",
    dSigned.r?.success === true && dDraft.r?.success === true && G.__F.model === 0 && G.__F.houseTermsRead === 0, { model: G.__F.model, house: G.__F.houseTermsRead, signed: dSigned.r?.success, draft: dDraft.r?.success })
  const aipSrc = stripComments(raw("app/actions/ai-listing-presentation.ts"))
  const fnSpan = (src: string, name: string) => { const i = src.indexOf(`export async function ${name}`); if (i < 0) return ""; const j = src.indexOf("\nexport ", i + 10); return src.slice(i, j < 0 ? undefined : j) }
  const MODEL_CALL = /\b(generateObject|bookedGenerateObject|generateText|generateTextRouted|generateObjectRouted|resolveModel)\s*\(/
  check("T19 NEGATIVE — generateSellerNetSheet's stripped source calls no model (no generateObject / bookedGenerateObject / resolveModel)",
    fnSpan(aipSrc, "generateSellerNetSheet").length > 0 && !MODEL_CALL.test(fnSpan(aipSrc, "generateSellerNetSheet")))
  check("…POSITIVE CONTROL: the scan sees a planted `bookedGenerateObject(` in code and not in a comment",
    MODEL_CALL.test(stripComments("const r = await bookedGenerateObject({})")) && !MODEL_CALL.test(stripComments("// const r = await bookedGenerateObject({})")))
  for (const [seat, label] of [[U_CONTACT, "contact"], [U_VENDOR, "vendor"]] as const) {
    fresh(seat)
    const d = await drive(() => AIP.generateSellerNetSheet({ listingId: L_SIGNED, salePrice: 500000, state: "FL" }))
    // Refused FOR ITS SEAT (a refusal for any other reason — a broken door — is not this rule holding).
    check(`T19 ROLE NEGATIVE — a ${label} seat is refused by generateSellerNetSheet for its seat (CLAUDE.md §5: no financials but their own) and reads no signed rate`,
      d.r?.success === false && /seat/i.test(String(d.r?.error ?? "")) && !mentionsFigure(text(d.r), "12500"), d.r ?? d.threw)
  }
  fresh(U_BROKER)
  const dBroker = await drive(() => AIP.generateSellerNetSheet({ salePrice: 500000, state: "FL" }))
  check("…POSITIVE CONTROL: a broker (tenant roster) is admitted", dBroker.r?.success === true, dBroker.r ?? dBroker.threw)

  const CALC = await tryLoad("app/actions/calculators.ts")
  fresh(U_AGENT)
  const base = { homeValue: 500000, mortgageBalance: 200000, location: "Miami", state: "FL", brokerageId: B1, titleEscrowFees: 3000, transferTaxAmount: 0 }
  const cNone = await drive(() => CALC.calculateSellerNet(base))
  check("T19 DOOR NEGATIVE — calculateSellerNet with the house structure configured, no signed agreement and nothing typed ASKS; the house rate (6% = 30,000) is never read or priced",
    cNone.r?.success === false && G.__F.houseTermsRead === 0 && !mentionsFigure(text(cNone.r), "30000"), { r: cNone.r ?? cNone.threw, house: G.__F.houseTermsRead })
  fresh(U_AGENT)
  const cDeal = await drive(() => CALC.calculateSellerNet({ ...base, transactionId: TX1, listingCommissionPct: 6 }))
  check("T19 DOOR POSITIVE — named deal with an EXECUTED agreement: the signed 2.5% (12,500) prices the sheet and the typed 6% does not displace it",
    cDeal.r?.success === true && mentionsFigure(text(cDeal.r), "12500") && !mentionsFigure(text(cDeal.r), "30000") && G.__F.houseTermsRead === 0, { r: cDeal.r ?? cDeal.threw, house: G.__F.houseTermsRead })

  const OFF = await tryLoad("app/actions/seller-offers.ts")
  fresh(U_AGENT)
  const oSigned = await drive(() => OFF.calculateNetSheet({ offer_id: O_SIGNED, purchase_price: 500000, earnest_money: 5000, agent_commission: 0.06 }))
  check("T19 DOOR POSITIVE — the offer net sheet prices the offer's listing's EXECUTED agreement (12,500) over a typed 6%, and says so",
    oSigned.r?.success === true && oSigned.r.deductions?.agent_commission === 12500 && /signed agreement is used/.test(text(oSigned.r)), oSigned.r ?? oSigned.threw)
  fresh(U_AGENT)
  const oNone = await drive(() => OFF.calculateNetSheet({ offer_id: O_NONE, purchase_price: 500000, earnest_money: 5000 }))
  check("T19 DOOR NEGATIVE — no agreement and nothing typed: the offer net sheet prices NO commission (null, never the house 6%)",
    oNone.r?.success === true && oNone.r.deductions?.agent_commission === null && G.__F.houseTermsRead === 0, oNone.r ?? oNone.threw)
  fresh(U_VENDOR)
  const oVendor = await drive(() => OFF.calculateNetSheet({ offer_id: O_SIGNED, purchase_price: 500000, earnest_money: 5000 }))
  check("T19 ROLE NEGATIVE — a vendor seat is refused by the offer net sheet for its seat and reads no signed rate", oVendor.r?.success === false && /seat/i.test(String(oVendor.r?.error ?? "")) && !mentionsFigure(text(oVendor.r), "12500"), oVendor.r ?? oVendor.threw)

  // ═══ §B T20 ═══
  section("§B T20 — missing settlement data never appears as zero")
  const notProvided = NS.resolveSellerCommissionTerm ? attempt(() => NS.resolveSellerCommissionTerm({ signed: null })) : { __threw: "absent" }
  const bare = attempt(() => NS.buildSellerNetOptions({ prices: [{ pricePoint: "target", price: 500000, source: "the CMA mid" }], state: "TX", commission: notProvided })) as any
  const bareLines = bare?.options?.[0]?.lines ?? []
  check("T20 NEGATIVE — a not-provided figure carries NO amount at all (not 0, not null): every missing line is {status:'not_provided'} without `amount`",
    bareLines.length >= 9 && bareLines.filter((l: any) => l.figure.status === "not_provided").every((l: any) => !("amount" in l.figure)), threw(bare) ? bare : bareLines.map((l: any) => l.figure))
  check("…and the one text helper prints it as \"not provided\"", bareLines.length > 0 && bareLines.every((l: any) => l.figure.status !== "not_provided" || NS.settlementFigureText(l.figure) === "not provided"))
  const full = attempt(() => NS.buildSellerNetOptions({
    prices: [{ pricePoint: "target", price: 500000, source: "the CMA mid" }], state: "TX",
    commission: NS.resolveSellerCommissionTerm({ signed: { ratePct: 2.5, flatAmount: null, label: "Listing 2.5% per listing agreement" } }),
    known: Object.fromEntries(["transferTax", "ownerTitle", "settlementFee", "recording", "mortgagePayoff", "propertyTaxes", "hoa", "sellerCredits"].map((k) => [k, { amount: 100, source: { kind: "document", name: `${k} statement`, date: null } }])),
  })) as any
  check("T20 POSITIVE — with nothing supplied the headline is a PARTIAL figure: \"Estimated proceeds BEFORE … mortgage payoff …\"",
    bare?.options?.[0]?.partial === true && /^Estimated proceeds BEFORE/.test(String(bare.options[0].proceedsLabel)) && /mortgage payoff/i.test(String(bare.options[0].proceedsLabel)), bare?.options?.[0]?.proceedsLabel)
  check("…POSITIVE CONTROL: with every line supplied from a named document the sheet is complete (partial false, no BEFORE)",
    full?.options?.[0]?.partial === false && !/BEFORE/.test(String(full.options[0].proceedsLabel)), threw(full) ? full : full?.options?.[0]?.missing)
  check("T20 PRINT NEGATIVE — the printed net sheet with a missing commission prints no \"$0\" anywhere and every proceeds line says BEFORE",
    !!printNo?.ok && !DOLLAR_ZERO.test(noText) && /Estimated proceeds BEFORE/.test(noText) && /not provided/.test(noText), threw(printNo) ? printNo : noText.slice(0, 500))
  check("T20 PRINT NEGATIVE — the net-sheet slide's title carries the BEFORE qualifier (not a bare \"Estimated net\")",
    !!printNo?.ok && printNo.input.slides.some((s: any) => s.layout === "net-sheet" && /BEFORE/.test(String(s.title))), printNo?.ok ? printNo.input.slides.map((s: any) => s.title) : printNo)

  // The deck chart: one chart never mixes rows with and without commission (coordinator defect 3).
  const chartRows = (mixed: boolean) => [
    { label: "Conservative", listPrice: 584000, commission: mixed ? null : 35040, commissionBasis: null, closingCosts: null, proceeds: 584000, proceedsLabel: "Estimated proceeds BEFORE closing costs — not yet provided" },
    { label: "Target", listPrice: 612000, commission: 36720, commissionBasis: "example", closingCosts: null, proceeds: 575280, proceedsLabel: "Estimated proceeds BEFORE closing costs — not yet provided" },
  ]
  const deck = async (mixed: boolean) => PDF.renderPresentationPdf({ title: "Net sheet", brand: BRAND, pageSize: "letter_landscape", preparedDateLabel: "date not recorded", slides: [{ layout: "net-sheet", title: "Estimated proceeds BEFORE inputs not yet provided", rows: chartRows(mixed) }], createdAt: new Date(0) }, { font: null })
  const dMixed = await drive(() => deck(true)), dSame = await drive(() => deck(false))
  const bars = (d: any) => (d?.r?.geometry ?? []).filter((g: any) => g.role === "bar_value_label").length
  check("T20 NEGATIVE — a deck chart whose options mix with- and without-commission rows draws NO bars", !!dMixed.r && bars(dMixed) === 0, dMixed.threw ?? bars(dMixed))
  check("…POSITIVE CONTROL: the same chart with one commission basis draws its bars", !!dSame.r && bars(dSame) > 0, dSame.threw ?? bars(dSame))

  // Jurisdiction: statute rows, county exclusion, attorney closings, state mismatch.
  const fl = attempt(() => NS.buildSellerNetOptions({ prices: [{ pricePoint: "target", price: 500000, source: "the CMA mid" }], state: "FL", county: "Duval", commission: notProvided })) as any
  const flTax = fl?.options?.[0]?.lines?.find((l: any) => l.key === "transferTax")?.figure
  check("T20 POSITIVE — Florida's documentary stamp line comes from the CITED statute row: citation, effective-date field and the counsel / owner-to-confirm flag ride on the figure",
    flTax?.status === "provided" && flTax.source?.kind === "statute" && String(flTax.source.citation ?? "").length > 0 && "effectiveDate" in flTax.source && flTax.source.confirm === "counsel_owner_to_confirm", threw(fl) ? fl : flTax)
  const dade = attempt(() => NS.buildSellerNetOptions({ prices: [{ pricePoint: "target", price: 500000, source: "the CMA mid" }], state: "FL", county: "Miami-Dade", commission: notProvided })) as any
  const dadeTax = dade?.options?.[0]?.lines?.find((l: any) => l.key === "transferTax")?.figure
  check("T20 NEGATIVE — Miami-Dade (its own rate) is not priced at the state row: not provided, no amount", dadeTax?.status === "not_provided" && !("amount" in (dadeTax ?? {})), dadeTax)
  const ga = attempt(() => NS.buildSellerNetOptions({ prices: [{ pricePoint: "target", price: 500000, source: "the CMA mid" }], state: "GA", commission: notProvided })) as any
  const gaFee = ga?.options?.[0]?.lines?.find((l: any) => l.key === "settlementFee")
  check("T20 POSITIVE — an attorney-closing state (Georgia) asks for the closing attorney's fee and invents none",
    gaFee?.label === "Closing attorney fee" && gaFee.figure.status === "not_provided" && (ga.requiredInputs ?? []).some((x: string) => /attorney/i.test(x)), threw(ga) ? ga : gaFee)
  const flFee = fl?.options?.[0]?.lines?.find((l: any) => l.key === "settlementFee")
  check("…POSITIVE CONTROL: Florida (a title-agent state) is not labelled an attorney closing", !!flFee && flFee.label !== "Closing attorney fee", flFee?.label)
  const quote = (st: string) => attempt(() => NS.buildSellerNetOptions({ prices: [{ pricePoint: "target", price: 500000, source: "the CMA mid" }], state: "FL", commission: notProvided, known: { ownerTitle: { amount: 2100, source: { kind: "settlement_input", name: "Coastal Title quote", date: "2026-11-02", state: st } } } })) as any
  const qGA = quote("GA"), qFL = quote("FL")
  const owner = (s: any) => s?.options?.[0]?.lines?.find((l: any) => l.key === "ownerTitle")?.figure
  check("T20 NEGATIVE — a quote for ANOTHER state (GA) on a Florida property is refused with a reason and not printed",
    owner(qGA)?.status === "not_provided" && (qGA.refusals ?? []).some((x: string) => /GA/.test(x) && /FL/.test(x)), threw(qGA) ? qGA : { fig: owner(qGA), refusals: qGA?.refusals })
  check("…POSITIVE CONTROL: the same quote for FL is printed with its named source and date", owner(qFL)?.status === "provided" && owner(qFL).amount === 2100 && /Coastal Title quote, 2026-11-02/.test(owner(qFL).label), owner(qFL))
  const undated = attempt(() => NS.buildSellerNetOptions({ prices: [{ pricePoint: "target", price: 500000, source: "the CMA mid" }], state: "FL", commission: notProvided, known: { recording: { amount: 300, source: { kind: "settlement_input", name: "Coastal Title quote", date: "" } }, hoa: { amount: -5, source: { kind: "document", name: "HOA statement", date: null } } } })) as any
  check("T20 NEGATIVE — unsupported settlement input (an undated quote, a negative amount) is refused, never printed",
    undated?.options?.[0]?.lines?.find((l: any) => l.key === "recording")?.figure?.status === "not_provided" && undated.options[0].lines.find((l: any) => l.key === "hoa").figure.status === "not_provided" && (undated.refusals ?? []).length >= 2, threw(undated) ? undated : undated?.refusals)

  const eq = attempt(() => EQ.estimateSellerNetProceeds({ estimatedValue: 600000, mortgageBalance: 300000, commissionRate: 0.06 })) as any
  check("T20 NEGATIVE — the portal equity estimate prices no invented 0.5% tax / 1% closing cost (taxes 0, other 0, closingCostsIncluded false)",
    eq?.breakdown?.taxes === 0 && eq.breakdown.other === 0 && eq.closingCostsIncluded === false, threw(eq) ? eq : eq?.breakdown)
  check("…and its seller-facing line says the figure is BEFORE closing costs", !threw(eq) && /BEFORE[^.]*closing costs/.test(String(attempt(() => EQ.clientEquityFraming(eq).line) as any)))
  const eqFull = attempt(() => EQ.estimateSellerNetProceeds({ estimatedValue: 600000, mortgageBalance: 300000, commissionRate: 0.06, transferTaxes: 3000, otherClosingCosts: 6000 })) as any
  check("…POSITIVE CONTROL: supplied closing-cost figures are priced (net 255,000) and the estimate says they are included", eqFull?.netProceeds === 255000 && eqFull.closingCostsIncluded === true, threw(eqFull) ? eqFull : eqFull?.netProceeds)
  check("T20 DOOR NEGATIVE — the offer net sheet with no closing-cost quote prints closing costs as null (not provided) and a BEFORE label",
    oNone.r?.success === true && oNone.r.deductions?.closing_costs === null && /BEFORE/.test(String(oNone.r.proceeds_label)), oNone.r ?? oNone.threw)

  // ═══ §E follow-up ═══
  section("§E follow-up — ONE producer, the band rule, the price-point rule, the payoff, the buyer-broker overlap")
  const SURF = ["app/dashboard/listings/[id]/cma/tabs/net-sheet-tab.tsx", "app/actions/seller-cma.ts", "app/components/portal/NetSheetCalculator.tsx", "app/actions/cma-presentation/net-sheet-calculator.ts"]
  const ONE = /\bbuildSellerNetOptions\(/, OTHER = /\b(sellerNetScenario|scenarioPrice)\(|runCalculator\(\s*["']seller_net_sheet["']/
  const surfSrc = SURF.map((f) => ({ f, c: blankStrings(stripComments(raw(f))), k: stripComments(raw(f)) }))
  const offOne = surfSrc.filter((x) => !ONE.test(x.c) || OTHER.test(x.k))
  check(`FU1 ONE PRODUCER — the ${SURF.length} seller-net surfaces (CMA tab, saved sheet, portal calculator, CMA presentation) compute through buildSellerNetOptions and through no other seller-net producer (stripped source)`,
    surfSrc.every((x) => x.c.length > 0) && offOne.length === 0, offOne.map((x) => x.f))
  const engSrc = stripComments(raw("lib/calculators/engine.ts"))
  const sellerCase = (() => { const i = engSrc.indexOf('case "seller_net_sheet"'); return i < 0 ? "" : engSrc.slice(i, engSrc.indexOf('case "buyer_payment"', i)) })()
  check("FU1 …and the engine's seller_net_sheet case delegates its lines and totals to the same producer (no second summation)", sellerCase.length > 0 && ONE.test(sellerCase) && !/lines\.reduce\(/.test(sellerCase), sellerCase.slice(0, 200))
  check("FU1 POSITIVE CONTROL: the producer scan sees a planted call and ignores one inside a comment",
    ONE.test(blankStrings(stripComments("const s = buildSellerNetOptions({})"))) && !ONE.test(blankStrings(stripComments("// buildSellerNetOptions({})"))) && OTHER.test(stripComments('runCalculator("seller_net_sheet", {})')) && !OTHER.test(stripComments('// sellerNetScenario("x")')))

  const BAND_INTO = /\.midpoint\b|regionalMidpoint|resolveClosingCosts\(|closing_cost_percent/
  const bandHits = surfSrc.filter((x) => BAND_INTO.test(x.c))
  check("FU2 BAND RULE — no surface lets a regional band midpoint or a house closing-cost percent into a proceeds figure (stripped source)", bandHits.length === 0, bandHits.map((x) => [x.f, (x.c.match(BAND_INTO) ?? [])[0]]))
  const bandShown = SURF.filter((f) => /deriveNetSheetClosingCostSection\(/.test(stripComments(raw(f))))
  check("FU2 …every surface that shows the band shows it with the one reference wording (REGIONAL_BAND_REFERENCE_NOTE) and its citation",
    bandShown.length >= 3 && bandShown.every((f) => /REGIONAL_BAND_REFERENCE_NOTE/.test(stripComments(raw(f))) && /REGIONAL_CONVENTION_CITATION/.test(stripComments(raw(f)))), bandShown)
  check("FU2 POSITIVE CONTROL: the band scan sees `closingSection?.midpoint` in code and not in a comment",
    BAND_INTO.test(blankStrings(stripComments("const c = closingSection?.midpoint ?? null"))) && !BAND_INTO.test(blankStrings(stripComments("// closingSection?.midpoint"))))
  // WAVE 158 (integration): resolveClosingCosts is retired (tombstone at lib/offers/net-sheet-calc.ts), so the live tree can no longer
  // show the scan a call — this fixture keeps that alternative of BAND_INTO proven to fire, and proven silent on a tombstone.
  check("FU2 POSITIVE CONTROL: the band scan sees a planted `resolveClosingCosts(` call (fixture, not the live file) and ignores the retired name in a tombstone comment",
    BAND_INTO.test(blankStrings(stripComments("const cc = resolveClosingCosts({ explicitAmount: null, brokerageClosingCostPercent: 0.02, regionalMidpoint: 9000, salePrice: 500000 })"))) && !BAND_INTO.test(blankStrings(stripComments("// TOMBSTONE: resolveClosingCosts({...}) stood here"))))

  const PP = NS.sellerNetPricePoints ? attempt(() => NS.sellerNetPricePoints({ cma: CMA, typedPrice: 600000 })) as any : null
  const PT = NS.sellerNetPricePoints ? attempt(() => NS.sellerNetPricePoints({ typedPrice: 600000 })) as any : null
  check("FU3 PRICE POINTS — with a CMA range the three prices ARE its low / mid / high; with only a typed price the offsets are labelled illustrations of it",
    Array.isArray(PP) && PP.map((p: any) => p.price).join(",") === `${CMA.low},${CMA.mid},${CMA.high}` && Array.isArray(PT) && PT[0].price === 570000 && PT[2].price === 630000 && PT.filter((p: any) => p.pricePoint !== "target").every((p: any) => /^Illustration: 5% (below|above) the price you entered$/.test(p.label)), { PP, PT })
  const LEGACY_NAMES = /Quick Sale|Premium \(\+|Conservative \(-|Optimistic \(\+|% Below Ask|% Over Ask/
  const legacy = surfSrc.filter((x) => LEGACY_NAMES.test(stripComments(raw(x.f))))
  check("FU3 …no surface prints an unlabelled ±5% name (\"Quick Sale\", \"Premium (+5%)\", \"Conservative (-5%)\", \"5% Below Ask\")", legacy.length === 0, legacy.map((x) => x.f))

  // DRIVEN: the saved sheet (app/actions/seller-cma.ts saveNetSheet) — no quote, no payoff, a CMA on file.
  const SC = await tryLoad("app/actions/seller-cma.ts")
  fresh(U_AGENT)
  const saved = await drive(() => SC.saveNetSheet({ listingId: L_DRAFT, contactId: C_SELL, salePrice: 600000, listingCommissionRate: 3 }))
  const row = (G.__F.mem?.tables?.net_sheet_calculations ?? [])[0]
  check("FU4 DOOR — saving a sheet with no closing quote and no payoff stores both as NULL (not 0), and the total's label says BEFORE mortgage payoff",
    saved.r?.success === true && !!row && row.closing_costs === null && row.mortgage_payoff_amount === null && /BEFORE[^"]*mortgage payoff/.test(text(row.scenarios)), saved.r ?? saved.threw)
  check("FU4 …its scenarios are the price you entered plus the CMA's own low / recommended / high — no multiplier",
    !!row && Array.isArray(row.scenarios) && [CMA.low, CMA.mid, CMA.high].every((p) => row.scenarios.some((x: any) => x.salePrice === p)) && !row.scenarios.some((x: any) => x.salePrice === 570000 || x.salePrice === 630000), row?.scenarios)
  check("FU4 …a DRAFT agreement's 6% is not the commission: the 3% typed is stored as the example, and nothing read the house structure",
    !!row && row.listing_commission_rate === 3 && G.__F.houseTermsRead === 0, { rate: row?.listing_commission_rate, house: G.__F.houseTermsRead })

  // DRIVEN: the CMA presentation door (generateNetSheet).
  const CP = await tryLoad("app/actions/cma-presentation/net-sheet-calculator.ts")
  fresh(U_AGENT)
  const gen = await drive(() => CP.generateNetSheet({ listingId: L_DRAFT, contactId: id(), agentId: A_AGENT, salePrice: 600000, listingCommissionRate: 3 }))
  const sc0 = gen.r?.scenarios?.[0]
  const sc0Close = sc0?.lines?.find((l: any) => l.key === "settlementFee" || l.key === "closingCosts")
  check("FU5 DOOR — the CMA presentation with no quote and no payoff: the closing line is NOT PROVIDED (no amount) and the total is BEFORE mortgage payoff",
    gen.r?.success === true && sc0Close?.figure?.status === "not_provided" && !("amount" in (sc0Close?.figure ?? {})) && /BEFORE[^.]*mortgage payoff/.test(String(sc0?.proceedsLabel)), gen.r ?? gen.threw)
  check("FU5 …its other scenarios are the CMA's low / recommended / high, each named for it",
    gen.r?.success === true && [CMA.low, CMA.mid, CMA.high].every((p) => gen.r.scenarios.some((x: any) => x.price === p && /^CMA /.test(String(x.scenarioName)))), gen.r?.scenarios?.map((x: any) => [x.scenarioName, x.price]))

  // ENGINE: a payoff nobody provided is not zero (every engine caller inherits this).
  const ENG = await tryLoad("lib/calculators/engine.ts")
  const noPay = ENG.runCalculator ? attempt(() => ENG.runCalculator("seller_net_sheet", { salePrice: 500000, listingCommissionPct: 3, titleEscrowFees: 4000, includeTransferTax: "no", proratedPropertyTax: 0, hoaAtClosing: 0, sellerConcessions: 0 }, { audience: "public" })) as any : null
  check("FU6 ENGINE — with no payoff entered the engine computes, prints NO payoff line, and its headline says BEFORE mortgage payoff",
    noPay?.ok === true && !noPay.lines.some((l: any) => l.key === "mortgagePayoff") && /^Estimated proceeds BEFORE mortgage payoff\b/.test(String(noPay.headline?.label)), threw(noPay) ? noPay : noPay?.ok ? noPay.headline : noPay)
  const zeroPay = ENG.runCalculator ? attempt(() => ENG.runCalculator("seller_net_sheet", { salePrice: 500000, mortgagePayoff: 0, listingCommissionPct: 3, titleEscrowFees: 4000, includeTransferTax: "no", proratedPropertyTax: 0, hoaAtClosing: 0, sellerConcessions: 0 }, { audience: "public" })) as any : null
  check("FU6 …POSITIVE CONTROL: a payoff ENTERED as 0 (owned free and clear) is honoured — a $0 line and a complete label",
    zeroPay?.ok === true && zeroPay.lines.find((l: any) => l.key === "mortgagePayoff")?.amount === 0 && !/BEFORE/.test(String(zeroPay.headline?.label)), threw(zeroPay) ? zeroPay : zeroPay?.headline)
  // WAVE 158 (integration): the engine adapter sellerNetScenario is retired (no product caller); the same facts now go to its survivor,
  // THE ONE producer — a payoff nobody gave is a NOT PROVIDED line with no amount, and the total is BEFORE mortgage payoff.
  const viaOne = NS.buildSellerNetOptions ? attempt(() => NS.buildSellerNetOptions({ prices: [{ pricePoint: "target", price: 500000, source: "the sale price entered" }], state: null, commission: NS.resolveSellerCommissionTerm({ enteredPct: 3 }), known: { closingCosts: { amount: 4000, source: { kind: "user_entered", name: "closing quote" } } } })) as any : null
  const payLine = viaOne?.options?.[0]?.lines?.find((l: any) => l.key === "mortgagePayoff")
  check("FU6 …the one producer (survivor of the retired sellerNetScenario adapter) never fills a missing payoff with 0: the payoff line is not provided with no amount, label BEFORE mortgage payoff",
    payLine?.figure?.status === "not_provided" && !("amount" in (payLine?.figure ?? { amount: 0 })) && /BEFORE[^.]*mortgage payoff/.test(String(viaOne?.options?.[0]?.proceedsLabel)), threw(viaOne) ? viaOne : payLine)
  const pdfSpec = await tryLoad("lib/documents/client-pdf.ts")
  const specText = pdfSpec.netSheetPdfSpec ? text(attempt(() => pdfSpec.netSheetPdfSpec({ propertyAddress: "1 Main", scenarios: [{ label: "Selected", salePrice: 500000, commission: 15000, closingCosts: null, mortgagePayoff: null, netProceeds: 485000 }] }, BRAND as never, "date not recorded"))) : ""
  check("FU6 PRINT — the net-sheet PDF prints a missing payoff and closing cost as \"not provided\" (not dropped, not $0) and the total says BEFORE them",
    /Less: mortgage payoff","not provided/.test(specText) && /Less: closing costs","not provided/.test(specText) && /BEFORE[^"]*mortgage payoff/.test(specText) && !DOLLAR_ZERO.test(specText), specText.slice(0, 600))
  const portalPage = stripComments(raw("app/portal/[contactId]/offers/page.tsx"))
  check("FU6 SOURCE — the portal page no longer hands the calculator a hardcoded payoff of 0", portalPage.length > 0 && !/currentMortgageBalance=\{0\}/.test(portalPage))

  // ITEM 5: the agreement's TOTAL rate + a typed buyer-broker figure on the internal calculator.
  const runCalc = async (tx: string) => { fresh(U_AGENT); return drive(() => CALC.calculateSellerNet({ homeValue: 500000, mortgageBalance: 200000, location: "Tampa", state: "FL", brokerageId: B1, transactionId: tx, titleEscrowFees: 3200, transferTaxAmount: 0, buyerBrokerCompPct: 2.5 })) }
  const overlap = await runCalc(TX2), separate = await runCalc(TX1)
  const bb = (r: any) => Number(r?.cost_breakdown?.["Buyer-broker compensation"] ?? 0)
  check("FU7 OVERLAP FIXTURE — a signed TOTAL of 5% plus a typed 2.5% buyer-broker figure charges $25,000 ONCE (the buyer-broker share is not counted twice) and says why",
    overlap.r?.success === true && Number(overlap.r.cost_breakdown?.["Listing commission"]) === 25000 && bb(overlap.r) === 0 && (overlap.r.notes ?? []).some((n: string) => /already includes the buyer-broker share/.test(n)), overlap.r ?? overlap.threw)
  check("FU7 NEGATIVE CONTROL — a signed LISTING-SIDE 2.5% (no buyer share in it) plus the same typed 2.5% buyer-broker figure keeps BOTH lines ($12,500 + $12,500)",
    separate.r?.success === true && Number(separate.r.cost_breakdown?.["Listing commission"]) === 12500 && bb(separate.r) === 12500, separate.r ?? separate.threw)

  // ═══ §C #16 ═══
  section("§C W157 #16 — one closing-statement doc_type vocabulary")
  const FINAL = (CDA.FINAL_STATEMENT_DOC_TYPES ?? []) as readonly string[], ALL = (CDA.CLOSING_STATEMENT_DOC_TYPES ?? []) as readonly string[]
  check("#16 POSITIVE — cda-closing-policy.ts exports the one vocabulary; the final family includes the `final_closing_disclosure` the CDA and title portals write",
    FINAL.includes("final_closing_disclosure") && FINAL.includes("final_settlement_statement") && ALL.includes("preliminary_closing_disclosure") && ALL.includes("settlement_statement"), { FINAL, ALL })
  const READERS = ["lib/commission/cda-correction.ts", "lib/offers/closing-cost-accuracy.ts", "lib/net-sheet/net-sheet-guard-runner.ts", "lib/documents/auto-filer.ts"]
  // A list that spells TWO statement doc_types (a stage's required-documents list or the reconciliation's statement CLASSES name
  // one spelling beside a different vocabulary, and are not a second copy of this one).
  const SPELLING = "(?:final_settlement_statement|final_closing_disclosure|closing_disclosure|settlement_statement|preliminary_closing_disclosure)"
  const OWN_LIST = new RegExp(`\\[\\s*"${SPELLING}"\\s*,\\s*"${SPELLING}"`)
  const own = READERS.filter((f) => OWN_LIST.test(stripComments(raw(f))))
  check(`#16 NEGATIVE — none of the ${READERS.length} readers keeps its own spelled-out statement list (stripped source)`, READERS.every((f) => raw(f).length > 0) && own.length === 0, own)
  check("…POSITIVE CONTROL: the scan sees a planted inline list and not the same list inside a tombstone comment",
    OWN_LIST.test(stripComments(`.in("doc_type", ["final_settlement_statement", "closing_disclosure"])`)) && !OWN_LIST.test(stripComments(`// .in("doc_type", ["final_settlement_statement", "closing_disclosure"])`)))

  // ═══ §D ═══
  section("§D no invented settlement literal in the producers (comment-stripped source)")
  const LITERALS: Array<[string, RegExp, string]> = [
    ["lib/workflow/intelligence/listing-presentation-builder.ts", /0\.0025|\b1500\b|\b800\b|STATE_TRANSFER_TAX_RATE/, "the 0.25% transfer fallback, title $1,500, escrow $800"],
    ["app/components/features/offers/net-sheet-view.tsx", /offerPrice\s*\*\s*0\.01/, "closing costs at 1% of the price"],
    ["app/dashboard/listings/[id]/offers/components/offer-card.tsx", /closing_costs:\s*0\.02/, "closing costs at 2% of the price"],
    ["lib/seller-equity/equity-estimate.ts", /DEFAULT_TAX_RATE|DEFAULT_OTHER_COST_RATE|0\.005\b/, "taxes at 0.5% and other costs at 1% of value"],
    ["app/actions/seller-offers.ts", /purchase_price\s*\*\s*\(?\s*(?:params\.)?closing_costs\b/, "closing costs as a fraction of the price"],
  ]
  for (const [f, re, what] of LITERALS) {
    const src = stripComments(raw(f))
    check(`T20 NEGATIVE — ${f} no longer prices ${what}`, src.length > 0 && !re.test(src), src.length === 0 ? "file absent" : (src.match(re) ?? [])[0])
  }
  check("…POSITIVE CONTROL: each pattern sees its planted literal in code and not in a comment",
    /0\.0025/.test(stripComments("const t = price * 0.0025")) && !/0\.0025/.test(stripComments("// price * 0.0025")) && /offerPrice\s*\*\s*0\.01/.test(stripComments("const c = offerPrice * 0.01")) && /closing_costs:\s*0\.02/.test(stripComments("f({ closing_costs: 0.02 })")) && /purchase_price\s*\*\s*\(?\s*(?:params\.)?closing_costs\b/.test(stripComments("const c = purchase_price * closing_costs")) && /DEFAULT_TAX_RATE/.test(stripComments("export const DEFAULT_TAX_RATE = 0.005")))

  console.log("\n──────────────────────────────────────────────────")
  if (fails.length) { console.log("FAILURES:"); for (const f of fails) console.log(`  - ${f}`) }
  console.log(`${passed} passed, ${failed} failed`)
  console.log(failed === 0 ? "WAVE158_F_PASS" : "WAVE158_F_FAIL")
  console.log(`
BLIND SPOTS (stated, not hidden):
  · The PDF is checked through the renderer's own geometry (bar value labels), not by reading the drawn text: the "BEFORE" caption
    under a chart is asserted on the slide input, not extracted from the PDF bytes.
  · Payout splits, pending payouts and team payment topologies (direct vs team-intermediary) are NOT re-driven here: they are 157F's
    doors and are held by scripts/wave157-f-guard.ts. This lane changed no payout code; the seller-facing commission figure is the
    signed agreement's gross listing commission, upstream of any split.
  · Role visibility is driven on three net-sheet doors (generateSellerNetSheet, calculateNetSheet, and the internal calculator via
    wave157-r1). The agent-sees-own-commission / team-lead-sees-team's rules on the commission screens are 157F's and not re-driven.
  · An old deal transferring between brokerages (lane 158A) is not tested here: listed CROSS-LANE for the integrator's canaries.
  · FU1 reads SOURCE for the four seller-net surfaces and the engine case; the CMA tab and the portal calculator are client
    components and are not rendered here (their producer is driven directly through buildSellerNetOptions / FU3 / FU6).
  · Other seller-net producers OUTSIDE these surfaces (computeNetProceeds for offer comparisons, lib/kernel/offer-net-sheet.ts,
    calcNetToSeller in offer-math) are not consolidated by this lane — listed in the report as not done.
  · net_sheet_calculations column nullability is not visible in any checked-in DDL: FU4 proves the door WRITES null; whether the live
    columns accept it is unresolved until the integrator's live run.
  · Statute rows carry effectiveDate: null where the source page states none — the field is present and flagged for counsel / owner.
`)
  process.exit(failed === 0 ? 0 : 1)
}

main().catch((e) => { console.error(e); console.log(`${passed} passed, ${failed + 1} failed`); console.log("WAVE158_F_FAIL"); process.exit(1) })
