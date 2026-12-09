#!/usr/bin/env tsx
/**
 * scripts/wave159-d-guard.ts — wave 159, lane 159D. THEM-FIRST SELLER CONSULTATION: ONE SOURCE SNAPSHOT → the agent's meeting
 * pack, the seller's chaptered avatar series and the optional box kit; a DISTINCT buyer path. Acceptance 32–45, driven.
 *
 * Survivors extended (never re-created): lib/listing-presentation/{section-drip, presell-policy, box-kit-order, meeting-kit,
 * section-render, prelisting-delivery}.ts, lib/cma/seller-upgrades.ts, lib/remotion/{media-host, render-coordinator}.ts,
 * lib/workflow-orchestrator/chains/listing-appt-prep.ts, lib/workflow/intelligence/listing-presentation-builder.ts.
 *
 * SIMULATED: the database is scripts/in-memory-supabase.ts (the drip's one inner join emulated, as wave158-e does); dispatchEmail,
 * the portal fan-out, the entitlement gate, the section renderer, the buyer slide renderer, the narration pass and the CMA-reel
 * enqueue are COUNTED stubs installed with node:module registerHooks. No send, no provider, no render, no charge, no network.
 *
 *   T32 seven-full-day booking · T33 short-notice exception · T34 intake upgrades + correction re-render · T35 snapshot provenance
 *   T36 meaningful deck (creativity gate) · T37 same deck → avatar clips · T38 playable links + transcript · T39 full timed drip
 *   T40 cancellation · T41 reschedule · T42 box kit AND digital, one QR destination · T43 private seller reel · T44 printable pack
 *   T45 buyer representation: separate deck, zero CMA reel, zero seller series.
 *
 * RESUME (2026-12-07): owner canaries 43 (buyer pack: zero seller reels / net-sheet material) · 44 (every chapter clip before
 * the appointment, with receipts, one per tick) · 45 (a reschedule unlinks a clip that names the old day) · 46 (the box QR,
 * DECODED from each PDF, opens the same versioned packet), and the negatives of G159-07 (no price, no invention, plain words,
 * tenant brand), G159-09 (no seller prep from a buyer booking, cross-contamination both ways) and G159-10 (print grant, budget,
 * provider, label ≠ delivery, an old QR after a cancel / replacement / revoked recipient / unknown version).
 *
 * TIME: every date derives from the run (an hour-floored now). RED AT BASE: W159D_ROOT=<pre-wave tree>.
 */
import { existsSync, readFileSync, statSync } from "node:fs"
import { join } from "node:path"
import { pathToFileURL } from "node:url"
import { registerHooks, createRequire } from "node:module"
import { inflateSync } from "node:zlib"
import { stripComments, blankStrings } from "./strip-comments"
import { memSupabase, type MemClient, type Row } from "./in-memory-supabase"
import { mentionsFigure, figureFinderControl } from "./figure-absence"
import { makeSimulatedPlaybackFetch } from "./simulated-playback-fetch"
// WAVE 159 (round Y, lane Y1B): the sender now PROBES the stored file before a video rides a touch (readVideoRendition). The
// probe reads SIMULATED files (scripts/simulated-playback-fetch.ts) — never the network; an address it was not told about is a 404.
const SIMULATED_PLAYBACK = makeSimulatedPlaybackFetch()

const ROOT = process.env.W159D_ROOT || process.cwd()
const ORIGIN = "https://app.test"
process.env.NEXT_PUBLIC_APP_URL = ORIGIN
let passed = 0, failed = 0
const fails: string[] = []
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; console.log(`  ✓ ${name}`) } else { failed++; fails.push(name); console.log(`  ✗ ${name}${detail !== undefined ? `\n      ${JSON.stringify(detail)?.slice(0, 700)}` : ""}`) }
}
const section = (s: string) => console.log(`\n═══ ${s} ═══`)
/** Stripped source (comments gone — a tombstone is not a call site); `code` also blanks string literals. */
const src = (f: string) => { const p = join(ROOT, f); return existsSync(p) ? stripComments(readFileSync(p, "utf8")) : "" }
const code = (f: string) => { const p = join(ROOT, f); return existsSync(p) ? blankStrings(stripComments(readFileSync(p, "utf8"))) : "" }

// ── ids ──────────────────────────────────────────────────────────────────────────────────────────────────────────────────
const u = (p: string, n: number) => `${p}${String(n).padStart(7, "0")}-0000-4000-8000-000000001594`
const B1 = u("b", 1), B2 = u("b", 2)
const U_AGENT = u("a", 1), A1 = u("e", 1)
const C_RICH = u("c", 1), C_THIN = u("c", 2), C_FIX = u("c", 3), C_BUY = u("c", 4), C_DUP = u("c", 5), C_Q = u("c", 6)
const E_RICH = u("d", 1), E_THIN = u("d", 2), E_FIX = u("d", 3), E_DUP = u("d", 4), E_Q = u("d", 5)
const P_RICH = u("f", 1), P_THIN = u("f", 2), P_FIX = u("f", 3), P_BUY = u("f", 4), P_DUP1 = u("f", 5), P_DUP2 = u("f", 6), P_Q = u("f", 7), P_MIS = u("f", 8)
const V_OK = u("9", 1), V_QUEUED = u("9", 2)
const CMA_A = u("3", 1)

// ── seams ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────
const G = globalThis as any
G.__W159D = { mem: null as MemClient | null, sends: [] as Row[], reelCalls: [] as Row[], sectionRenders: [] as string[], buyerRenders: [] as string[], narrations: [] as string[] }
function joined(mem: MemClient): MemClient {
  const wrapB = (b: any, st: { embed: boolean; notNull: string[]; limit?: number }): any => new Proxy(b, {
    get(t, p) {
      if (p === "then") return (res: any, rej: any) => t.then((r: any) => {
        if (!st.embed || !r || r.error || !Array.isArray(r.data)) return res(r)
        const pres = mem.tables.listing_presentations ?? []
        const data = r.data.map((row: Row) => ({ ...row, listing_presentations: (() => { const p = pres.find((x) => x.id === row.presentation_id); return p ? { delivery_approved_at: p.delivery_approved_at ?? null, appointment_at: p.appointment_at ?? null, appointment_id: p.appointment_id ?? null } : null })() }))
          .filter((row: Row) => row.listing_presentations && st.notNull.every((c) => row.listing_presentations[c] !== null && row.listing_presentations[c] !== undefined))
          .slice(0, st.limit ?? Infinity)
        return res({ ...r, data })
      }, rej)
      if (p === "select") return (cols?: string, o?: any) => {
        if (typeof cols === "string" && cols.includes("listing_presentations!inner(")) { st.embed = true; cols = cols.replace(/,\s*listing_presentations!inner\([^)]*\)/, ",presentation_id") }
        return wrapB(t.select(cols, o), st)
      }
      if (p === "limit") return (n: number) => st.embed ? (st.limit = n, wrapB(t, st)) : wrapB(t.limit(n), st)
      if (p === "not") return (col: string, op: string, v: unknown) => col.startsWith("listing_presentations.") ? (st.notNull.push(col.slice("listing_presentations.".length)), wrapB(t, st)) : wrapB(t.not(col, op, v), st)
      const f = t[p]
      return typeof f === "function" ? (...a: any[]) => { const out = f.apply(t, a); return out === t ? wrapB(t, st) : out && typeof out.then === "function" && out !== t ? wrapB(out, st) : out } : f
    },
  })
  return new Proxy(mem, { get(t, p) { if (p === "from") return (tbl: string) => tbl === "presentation_sections" ? wrapB((t as any).from(tbl), { embed: false, notNull: [] }) : (t as any).from(tbl); return (t as any)[p] } }) as MemClient
}
G.__W159D.service = () => joined(G.__W159D.mem)
const real = (rel: string) => JSON.stringify(pathToFileURL(join(ROOT, rel)).href)

const BY_SPEC: Record<string, string> = {
  "server-only": "export {}",
  "@/lib/supabase/service": "export function createServiceClient(){ return globalThis.__W159D.service() }",
  // R2E-08 (the seller-pricing doors): the SESSION client is the same in-memory database with the seat the proof names signed in.
  "@/lib/supabase/server": "export async function createClient(){ const M = globalThis.__W159D; const s = M.service(); return new Proxy(s, { get(t, p){ if (p === 'auth') return { getUser: async () => M.sessionUser ? { data: { user: M.sessionUser }, error: null } : { data: { user: null }, error: { message: 'no session' } } }; return t[p] } }) }; export { createClient as createServerClient }",
  // THE MODEL — SIMULATED and COUNTED (no provider is called). A comparable prompt gets a score; anything else a price prediction.
  "@/lib/ai": "export async function generateAIResponse(o){ const M = globalThis.__W159D; (M.modelCalls ??= []).push({ feature: o?.metadata?.feature ?? null, brokerageId: o?.metadata?.brokerageId ?? null, prompt: String(o?.prompt ?? '') }); return { text: /comp analyst/.test(String(o?.prompt)) ? JSON.stringify({ score: 72, confidence_level: 'high', rationale: 'Close in size and age, sold recently.', risk_flags: ['older sale'], coaching_insight: 'Lead with this comparable.' }) : JSON.stringify({ predicted_price: 440000, confidence_score: 70, trend_direction: 'stable', trend_percentage: 1.5, days_to_sell_estimate: 30, market_factors: { supply_demand: 'balanced' } }) } }",
  "@/lib/providers/dispatch": "export async function dispatchEmail(p){ const M = globalThis.__W159D; M.sends.push(p); return { success: true, messageId: 'sg' + M.sends.length + '.f', providerKey: 'sendgrid' } }",
  "@/lib/storage/signed-doc-url": `export * from ${real("lib/storage/signed-doc-url.ts")}; export async function grantDoorLinksInText(_s, t){ return { ok: true, text: t } }`,
  "@/lib/security/secret-crypto": "export const encryptSecret = (x) => x; export const decryptSecret = (x) => x; export const isEncrypted = () => false",
  "@/lib/platform/site-url": `export function siteUrl(){ return ${JSON.stringify(ORIGIN)} }`,
  "@/lib/kernel/event-fanout": "export async function writePortalUpdate(){}",
  "@/lib/kernel/events": "export const KernelEvent = { PRESENTATION_SECTION_DELIVERED: 'presentation_section_delivered' }",
  "@/lib/video/avatar-render-orchestrator": "export async function resolveAvatarCompositeState(){ return { state: 'not_declared' } }",
  // COUNTED (wave 159 resume, G159-09): every lifecycle event a door records — `listing.appointment_set` starts the seller's prep.
  "@/lib/events/lifecycle-event-core": "export async function recordLifecycleEvent(_s, b, e){ const M = globalThis.__W159D; (M.events ??= []).push({ brokerageId: b, ...e }); return { ok: true, deduped: false, event: { id: 'evt-' + M.events.length }, dispatched: true } }",
  "@/lib/events/dispatcher-registry": "export function getRegisteredEventDispatcher(){ return async () => {} }",
  "@/lib/orchestrator/internal": "export async function orchestrateEvent(){}",
  "@/lib/workflow-orchestrator/engine": "export async function cancelRun(){ return { success: true } }",
  "@/lib/kernel/agent-identity-resolver": "export async function resolveUserIdToAgentRecord(){ return null }; export async function resolveAgentRecordToUserId(){ return null }",
  "@/lib/kernel/notification-engine": "export async function processKernelEvent(){ return {} }",
  "@/lib/kernel/write-sentinel": "export async function sentinelWrite(_s, q){ const r = await q; return !r.error }; export async function recordBestEffortLoss(){}",
  "@/lib/billing/billing-access": "export async function mayUseAndAfford(){ return { allowed: true, reason: 'ok', plan: null, remainingBudget: null } }; export const BILLING_NOTICE_SOURCES = new Set()",
  "@/lib/documents/artifact-producer": existsSync(join(ROOT, "lib/documents/artifact-producer.ts"))
    ? `export * from ${real("lib/documents/artifact-producer.ts")}; import * as R from ${real("lib/documents/artifact-producer.ts")}; export async function recordArtifactDeliveriesInSentBody(s, i){ return R.recordArtifactDeliveriesInSentBody(s, i) }`
    : "export async function recordArtifactDeliveriesInSentBody(){ return { recorded: 0, skipped: [] } }",
  "@/lib/kernel/brand-voice": `export * from ${real("lib/kernel/brand-voice.ts")}; export async function loadSenderVoiceBrief(){ return { version: 'v1', tagline: 'Calm plans.' } }`,
  "next/cache": "export function revalidatePath(){}; export function revalidateTag(){}",
  // THE PRICED MEETING REEL'S ENQUEUE — counted (it writes the row the real enqueue writes so a re-run can see it), never rendered.
  "@/lib/video/cma-reel-orchestrator": "export const CMA_REEL_COMPOSITION_ID = 'CMAReel'; export async function enqueueCmaReelRender(i){ const M = globalThis.__W159D; M.reelCalls.push(i); const id = 'reel-' + M.reelCalls.length; (M.mem.tables.remotion_composition_renders ??= []).push({ id, brokerage_id: i.brokerageId, composition_id: 'CMAReel', entity_type: i.entityType ?? null, entity_id: i.entityId ?? null, render_status: 'queued', output_url: null, input_props: {} }); return { ok: true, renderId: id } }",
  "@/lib/ai/generate": "export async function generateAIText(){ throw new Error('no model in the wave159-d guard') }",
  "@/lib/video/reel-brand": "export async function resolveReelBrand(){ return { primaryColor: '#1f3a5f', accentColor: '#c8a24a', brokerageName: 'Harbour & Co.', logoUrl: null } }",
  "@/lib/listing-presentation/marketing-system-resolver": "export async function resolveMarketingSystem(){ return { text: '', claims: [] } }",
  "@/lib/video/reel-voiceover": "export async function prepareReelVoiceover(){ return null }",
  "@/lib/video/video-metering": "export async function gateVideoCreation(){ return { allowed: false, reason: 'stub' } }; export async function meterVideoCreation(){}",
  // The BUYER slide renderer — counted; its section sequence stays the real one.
  "@/lib/buyer-consultation/consultation-render": existsSync(join(ROOT, "lib/buyer-consultation/consultation-render.ts"))
    ? `export * from ${real("lib/buyer-consultation/consultation-render.ts")}; export async function renderBuyerConsultationSlides(id){ globalThis.__W159D.buyerRenders.push(id); return { rendered: 0, skipped: 0 } }`
    : "export const BUYER_SECTION_SEQUENCE = []; export async function renderBuyerConsultationSlides(){ return {} }",
}
// The drip's SECTION renders and narration are counted stubs; everything else section-render exports (the meeting reel producer,
// the premeeting market facts) is the REAL module.
const RELATIVE_STUBS: Record<string, string> = {
  "./section-render": `export * from ${real("lib/listing-presentation/section-render.ts")}; export async function renderSectionsForPresentation(id){ globalThis.__W159D.sectionRenders.push(id); return { rendered: 0, skipped: 0, refused: 0, refusals: [] } }`,
  "./section-narration-orchestrator": "export async function narratePresentationSections(id){ globalThis.__W159D.narrations.push(id); return { sections: 0, avatarNarrated: 0, voiceOnly: 0, onScreenOnly: 0, hasVoiceClone: false, hasAvatarSource: false, avatarSubmitted: 0, avatarSkipped: [], refusals: [] } }",
}
const dataUrl = (c: string) => `data:text/javascript,${encodeURIComponent(c)}`
function aliasPath(rel: string): string | null {
  for (const c of [rel, `${rel}.ts`, `${rel}.tsx`, `${rel}/index.ts`]) { const p = join(ROOT, c); if (existsSync(p) && !statSync(p).isDirectory()) return p }
  return null
}
registerHooks({
  resolve(spec: string, ctx: any, next: any) {
    if (BY_SPEC[spec] !== undefined) return { url: dataUrl(BY_SPEC[spec]), shortCircuit: true }
    if (RELATIVE_STUBS[spec] !== undefined && /section-drip/.test(String(ctx?.parentURL ?? ""))) return { url: dataUrl(RELATIVE_STUBS[spec]), shortCircuit: true }
    const aliased = spec.startsWith("@/") ? aliasPath(spec.slice(2)) : null
    return aliased ? { url: pathToFileURL(aliased).href, shortCircuit: true } : next(spec, ctx)
  },
})
const tryLoad = async (p: string): Promise<any> => {
  if (!existsSync(join(ROOT, p))) { console.log(`  · ${p} does not exist in ${ROOT}`); return null }
  try { return await import(pathToFileURL(join(ROOT, p)).href) } catch (e) { console.log(`  · ${p} not loadable here (${(e as Error).message.slice(0, 200)})`); return null }
}
let quietDepth = 0
let saved: any = null
const quiet = async <T = any,>(fn: () => Promise<T>): Promise<T> => {
  if (quietDepth++ === 0) { saved = [console.warn, console.error, console.log]; console.warn = () => {}; console.error = () => {}; console.log = () => {} }
  try { return await fn() } finally { if (--quietDepth === 0) { [console.warn, console.error, console.log] = saved } }
}
async function drive(fn: () => Promise<any>): Promise<{ r: any; threw: string | null }> {
  try { return { r: await quiet(fn), threw: null } } catch (e) { return { r: undefined, threw: (e as Error)?.message ?? String(e) } }
}
const fn = (m: any, k: string) => (m && typeof m[k] === "function" ? m[k] : null)

// ── PDF QR DECODING (G159-10: "actual PDF QR decoding") ───────────────────────────────────────────────────────────────────
// The PDF engine draws each QR as VECTOR modules inside a /VipQr marked-content block (artifact-pdf drawQr). This reads them back
// out of the content stream, rebuilds the module matrix and DECODES it (format bits → mask → codewords → de-interleave → segments),
// with no knowledge of what was encoded. Versions 1–6 at error-correction level M (the one level the engine draws); anything else
// decodes to null. The control below proves the decoder on reference encodings before it is trusted on a PDF.
const reqCwd = createRequire(join(process.cwd(), "package.json"))
type Mat = boolean[][]
function decodeQrMatrix(mat: Mat): string | null {
  const n = mat.length, ver = (n - 17) / 4
  if (!Number.isInteger(ver) || ver < 1 || ver > 6 || mat.some((r) => r.length !== n)) return null
  let fmt = 0
  for (let i = 0; i < 15; i++) { const r = i < 6 ? i : i < 8 ? i + 1 : n - 15 + i; if (mat[r][8]) fmt |= 1 << i }
  const bch = (d: number) => { let v = d << 10; for (let b = 14; b >= 10; b--) if (v & (1 << b)) v ^= 0b10100110111 << (b - 10); return ((d << 10) | v) ^ 0x5412 }
  let best = { d: 99, ec: -1, mask: -1 }
  for (let ec = 0; ec < 4; ec++) for (let mk = 0; mk < 8; mk++) { let x = bch((ec << 3) | mk) ^ fmt, d = 0; while (x) { d += x & 1; x >>>= 1 } if (d < best.d) best = { d, ec, mask: mk } }
  if (best.d > 3 || best.ec !== 0) return null
  const res: Mat = Array.from({ length: n }, () => Array(n).fill(false))
  const box = (r0: number, c0: number, h: number, w: number) => { for (let r = r0; r < r0 + h; r++) for (let c = c0; c < c0 + w; c++) if (r >= 0 && c >= 0 && r < n && c < n) res[r][c] = true }
  box(0, 0, 9, 9); box(0, n - 8, 9, 8); box(n - 8, 0, 8, 9)
  for (let i = 0; i < n; i++) { res[6][i] = true; res[i][6] = true }
  const al = ([[], [], [6, 18], [6, 22], [6, 26], [6, 30], [6, 34]] as number[][])[ver]
  const last = al[al.length - 1]
  for (const r of al) for (const c of al) { if ((r === 6 && c === 6) || (r === 6 && c === last) || (r === last && c === 6)) continue; box(r - 2, c - 2, 5, 5) }
  const MASKS: Array<(i: number, j: number) => boolean> = [(i, j) => (i + j) % 2 === 0, (i) => i % 2 === 0, (_i, j) => j % 3 === 0, (i, j) => (i + j) % 3 === 0, (i, j) => (Math.floor(i / 2) + Math.floor(j / 3)) % 2 === 0, (i, j) => (i * j) % 2 + (i * j) % 3 === 0, (i, j) => ((i * j) % 2 + (i * j) % 3) % 2 === 0, (i, j) => ((i * j) % 3 + (i + j) % 2) % 2 === 0]
  const M = MASKS[best.mask]
  const bits: number[] = []
  let inc = -1, row = n - 1
  for (let col = n - 1; col > 0; col -= 2) {
    if (col === 6) col--
    for (;;) {
      for (let c = 0; c < 2; c++) { const cc = col - c; if (!res[row][cc]) bits.push(mat[row][cc] !== M(row, cc) ? 1 : 0) }
      row += inc
      if (row < 0 || row >= n) { row -= inc; inc = -inc; break }
    }
  }
  const cw: number[] = []
  for (let i = 0; i + 8 <= bits.length; i += 8) cw.push(bits.slice(i, i + 8).reduce((a, b) => (a << 1) | b, 0))
  const [nb, per] = ([[0, 0], [1, 16], [1, 28], [1, 44], [2, 32], [2, 43], [4, 27]] as number[][])[ver]
  const data: number[] = []
  for (let b = 0; b < nb; b++) for (let i = 0; i < per; i++) data.push(cw[i * nb + b])
  const bs = data.flatMap((x) => Array.from({ length: 8 }, (_, k) => (x >> (7 - k)) & 1))
  let p = 0
  const take = (k: number) => { let v = 0; for (let i = 0; i < k; i++) v = (v << 1) | (bs[p++] ?? 0); return v }
  const AN = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ $%*+-./:"
  let out = ""
  while (p + 4 <= bs.length) {
    const mode = take(4)
    if (mode === 0) break
    if (mode === 4) { const len = take(8); const bytes: number[] = []; for (let i = 0; i < len; i++) bytes.push(take(8)); out += Buffer.from(bytes).toString("utf8") }
    else if (mode === 1) { let len = take(10); while (len >= 3) { out += String(take(10)).padStart(3, "0"); len -= 3 } if (len === 2) out += String(take(7)).padStart(2, "0"); else if (len === 1) out += String(take(4)) }
    else if (mode === 2) { let len = take(9); while (len >= 2) { const v = take(11); out += AN[Math.floor(v / 45)] + AN[v % 45]; len -= 2 } if (len === 1) out += AN[take(6)] }
    else return null
  }
  return out
}
/** Every /VipQr vector block of a PDF rebuilt as a module matrix, and every link annotation's URI. */
async function pdfQrCodes(bytes: Uint8Array): Promise<{ matrices: Mat[]; uris: string[]; pages: number }> {
  const { PDFDocument, PDFName, PDFRawStream, PDFDict, PDFString, PDFHexString } = reqCwd("pdf-lib")
  const doc = await PDFDocument.load(bytes)
  const matrices: Mat[] = []
  for (const [, obj] of doc.context.enumerateIndirectObjects()) {
    if (!(obj instanceof PDFRawStream)) continue
    let text: string
    try { text = Buffer.from(obj.dict.get(PDFName.of("Filter")) ? inflateSync(obj.contents) : obj.contents).toString("latin1") } catch { continue }
    for (const block of text.split("/VipQr BMC").slice(1)) {
      const rects = [...block.split("EMC")[0].matchAll(/(-?[\d.]+) (-?[\d.]+) (-?[\d.]+) (-?[\d.]+) re/g)].map((m) => m.slice(1, 5).map(Number))
      if (!rects.length) continue
      const m = rects[0][2], minX = Math.min(...rects.map((r) => r[0])), top = Math.max(...rects.map((r) => r[1] + r[3]))
      const cells = rects.map((r) => [Math.round((top - (r[1] + r[3])) / m), Math.round((r[0] - minX) / m)])
      const n = Math.max(...cells.map((c) => Math.max(c[0], c[1]))) + 1
      const mat: Mat = Array.from({ length: n }, () => Array(n).fill(false))
      for (const [r, c] of cells) mat[r][c] = true
      matrices.push(mat)
    }
  }
  const uris: string[] = []
  for (const page of doc.getPages()) {
    const annots = page.node.Annots()
    for (let i = 0; annots && i < annots.size(); i++) {
      const a = annots.lookup(i, PDFDict)
      const uri = a.lookupMaybe(PDFName.of("A"), PDFDict)?.lookupMaybe(PDFName.of("URI"), PDFString, PDFHexString)
      if (uri) uris.push(uri.decodeText())
    }
  }
  return { matrices, uris, pages: doc.getPageCount() }
}
/** The text a reader can extract from each page of a PDF (pdf-parse over the stored bytes; one line per baseline). The reader
 *  READS bytes; it never composes them. pdf.js is handed a fresh Uint8Array, never a Node Buffer (wave157-d measured a small
 *  Buffer misread after larger documents). */
async function pdfPageTexts(bytes: Uint8Array): Promise<string[]> {
  const pdfParse = reqCwd("pdf-parse/lib/pdf-parse.js")
  const pages: string[] = []
  await quiet(() => pdfParse({ data: new Uint8Array(bytes) } as never, {
    pagerender: async (pd: any) => {
      const tc = await pd.getTextContent({ normalizeWhitespace: true, disableCombineTextItems: false })
      const lines = new Map<number, string[]>()
      for (const it of tc.items) { const y = Math.round(it.transform[5]); const l = lines.get(y) ?? []; l.push(it.str); lines.set(y, l) }
      const txt = [...lines.entries()].sort((a, b) => b[0] - a[0]).map(([, v]) => v.join(" ").replace(/\s+/g, " ").trim()).join("\n")
      pages.push(txt)
      return txt
    },
  }))
  return pages
}
const referenceMatrix = (text: string): Mat => { const q = reqCwd("qrcode").create(text, { errorCorrectionLevel: "M" }); const n = q.modules.size; return Array.from({ length: n }, (_, r) => Array.from({ length: n }, (_, c) => !!q.modules.get(r, c))) }

// ── TIME: from the run ───────────────────────────────────────────────────────────────────────────────────────────────────
const NOW = new Date(Math.floor(Date.now() / 3_600_000) * 3_600_000)
// WAVE 159 (round Y, lane Y1B — G159-N05, owner 2026-12-09: "one chapter about every other day"). The series here is driven
// part by part (each part's own clip, receipt, next trigger and send window). An eight-day booking now gets about four chapter
// messages with the other parts riding inside them, so these bookings are FIFTEEN days out: the real planner then gives one
// chapter per part on alternate days and every per-part assertion meets the part it was written for. (The eight-day cadence
// itself is asserted in scripts/wave157-m1-guard.ts F1, scripts/wave158-e-guard.ts T09 and scripts/wave159-y1b-guard.ts.)
const APPT_H = 15 * 24
const at = (h: number) => new Date(NOW.getTime() + h * 3_600_000)
const iso = (h: number) => at(h).toISOString()
const T = (t: string): Row[] => (G.__W159D.mem as MemClient).tables[t] ?? []
const rowsOf = (p: string) => T("presentation_sections").filter((s) => s.presentation_id === p).sort((a, b) => a.section_order - b.section_order)
const deliverAll = async () => ({ optionId: "deliver", channel: "email", format: null, waitHours: null, rationale: "the next part helps the seller now", evidence: ["history"], confidence: 0.9 })
const said = (value: unknown, h = -24) => ({ value, said_by: "seller", said_by_user_id: null, door: "seller_self_booking", at: iso(h) })
const RICH_ANSWERS = {
  preferred_timing: said("1-3_months"), next_home_secured: said("not_yet"),
  biggest_worry: said("Selling before we have found the next place"),
  home_story: said("We rebuilt the back porch ourselves; the morning light fills the kitchen"),
  roof_year: said(2019), windows_year: said(2021),
}
const intake = (id: string, b: string, c: string, answers: Row) => ({ id, brokerage_id: b, contact_id: c, calendar_event_id: null, listing_id: null, agent_user_id: U_AGENT, status: "partial", opened_door: "seller_self_booking", answers, requests: [], deferred_at: null, seller_token_hash: "0".repeat(64) })

function world(): MemClient {
  const pres = (id: string, c: string, ev: string | null, apptH: number, over: Row = {}): Row => ({ id, brokerage_id: B1, contact_id: c, agent_id: A1, agent_user_id: U_AGENT, property_address: "742 Evergreen Ter, Pace FL", presentation_type: "listing", appointment_at: iso(apptH), appointment_id: ev, delivery_approved_at: null, cma_low_value: 500000, cma_mid_value: 525000, cma_high_value: 550000, cma_narrative: "Steady demand.", slide_deck: { slides: [{ title: "Your home", layout: "content" }] }, state: "FL", status: "ready", built_at: iso(-2), created_at: iso(-2), ...over })
  const ev = (id: string, c: string, over: Row = {}): Row => ({ id, brokerage_id: B1, status: "scheduled", metadata: { lead_time_policy: { mode: "standard", full_programme_available: true } }, entity_type: "contact", entity_id: c, agent_user_id: U_AGENT, start_at: iso(APPT_H), ...over })
  return memSupabase({
    brokerages: [{ id: B1, name: "Harbour & Co." }, { id: B2, name: "Second Realty" }],
    users: [{ id: U_AGENT, brokerage_id: B1, user_type: "agent", first_name: "Dana", last_name: "Reyes", email: "dana@harbour.test" }],
    agents: [{ id: A1, user_id: U_AGENT, brokerage_id: B1 }],
    contacts: [C_RICH, C_THIN, C_FIX, C_BUY, C_DUP, C_Q].map((id, i) => ({ id, brokerage_id: B1, email: `seller${i + 1}@home.test`, email_opt_out: false, email_unsubscribed: false, opted_out_at: null, deleted_at: null, dnc_status: false, first_name: "Sam", last_name: "Seller" })),
    calendar_events: [ev(E_RICH, C_RICH), ev(E_THIN, C_THIN), ev(E_FIX, C_FIX), ev(E_DUP, C_DUP), ev(E_Q, C_Q)],
    listings: [],
    listing_presentations: [
      pres(P_RICH, C_RICH, E_RICH, APPT_H), pres(P_THIN, C_THIN, E_THIN, APPT_H), pres(P_FIX, C_FIX, E_FIX, APPT_H),
      pres(P_BUY, C_BUY, null, APPT_H, { presentation_type: "buyer_consultation", property_address: null, cma_low_value: null, cma_mid_value: null, cma_high_value: null }),
      pres(P_DUP1, C_DUP, E_DUP, APPT_H), pres(P_DUP2, C_DUP, E_DUP, APPT_H), pres(P_Q, C_Q, E_Q, APPT_H), pres(P_MIS, C_RICH, null, APPT_H),
    ],
    seller_intakes: [intake(u("6", 1), B1, C_RICH, RICH_ANSWERS), intake(u("6", 3), B1, C_FIX, RICH_ANSWERS), intake(u("6", 5), B1, C_DUP, RICH_ANSWERS), intake(u("6", 6), B1, C_Q, RICH_ANSWERS)],
    ai_video_projects: [
      { id: V_OK, brokerage_id: B1, agent_id: A1, status: "completed", video_url: "https://bucket.test/meet-dana.mp4", thumbnail_url: "https://bucket.test/meet-dana.jpg", compliance_status: "passed", approval_status: "approved", approved_at: iso(-5), completed_at: iso(-6), video_provider: "did", provider_voice_id: null, provider_metadata: {}, script_content: "Hi, I'm Dana Reyes. You told us the back porch you rebuilt is what you love most, so that is where your listing will start. Our meeting is next week.", captions_enabled: true },
      { id: V_QUEUED, brokerage_id: B1, agent_id: A1, status: "generating", video_url: null, thumbnail_url: null, compliance_status: "passed", approval_status: "approved", approved_at: iso(-5), completed_at: null, video_provider: "did", provider_voice_id: null, provider_metadata: {}, script_content: "QUEUED-SCRIPT words that must not print.", captions_enabled: true },
    ],
    agent_voice_profiles: [], agent_voice_consents: [],
    remotion_composition_renders: [],
    cma_reports: [{ id: CMA_A, brokerage_id: B1, contact_id: C_RICH, created_at: iso(-48) }],
    cma_comparables: [1, 2, 3].map((n) => ({ id: u("5", n), cma_id: CMA_A, address: `${n} Alpha Ln`, sale_price: 600000 + n, list_price: 610000, adjusted_price: 605000, sale_date: iso(-24 * 30 * n).slice(0, 10), days_on_market: 10 * n, source_provider: "rentcast" })),
    property_upgrades: [], valuation_requests: [], home_value_estimates: [],
    presentation_sections: [], marketing_agent_actions: [], tasks: [], notifications: [], messages: [], email_tracking: [], agent_action_ledger: [], brokerage_settings: [],
  }, { uuidIds: true })
}

// ── THE BOX-KIT WORLD (wave 159 resume: OC-30, G159-07/09/10) — fictional tenant, seller and two buyers ───────────────────────
const K = (n: number) => u("8", n)
const P_K = K(1), C_K = K(2), E_K = K(3), E_K2 = K(4), CMA_K = K(5), P_KB = K(6), C_KB = K(7), C_KB2 = K(8), P_KB2 = K(9), E_KB = K(10), E_KX = K(11), P_K2 = K(12), C_K2 = K(13), E_K3 = K(14), E_KB2 = K(15)
const K_APPT = iso(24 * 14)
const K_ANSWERS = {
  sale_goals: said("Be settled near our daughter before the school year"), preferred_timing: said("3-6_months"), next_home_secured: said("not_yet"),
  home_strengths: said("the screened back porch"), biggest_worry: said("showings with our two dogs"), roof_year: said(2021), windows_year: said(2019),
  home_story: said("We planted the oak by the driveway the year we moved in"), unusual_features: said("a workshop in the garage with its own circuit"),
  showing_preference: said("weekday afternoons, with a day's notice for the dogs"),
}
const K2_ANSWERS = {
  sale_goals: said("Downsize to a condo with no yard to keep"), preferred_timing: said("1-3_months"), next_home_secured: said("yes"),
  home_strengths: said("the corner lot and the morning light in the den"), biggest_worry: said("the price of the repairs the inspector will find"),
  home_story: said("My late husband built the bookshelves in the den"), likely_objections: said("the kitchen has its original cabinets"),
}
const kPres = (id: string, c: string, ev: string | null, over: Row = {}): Row => ({ id, brokerage_id: B1, agent_id: A1, agent_user_id: U_AGENT, contact_id: c, appointment_id: ev, appointment_at: K_APPT, property_address: "12 Example Oak Street, Pace, FL", state: "FL", presentation_type: "listing_presentation",
  cma_low_value: 410000, cma_mid_value: 432500, cma_high_value: 455000, cma_confidence: 0.78, cma_narrative: "The adjusted closed sales support a range near the target.",
  net_sheet: [["aggressive", 410000], ["target", 432500], ["stretch", 455000]].map(([pp2, p]) => ({ pricePoint: pp2, listPrice: p, estimatedCommission: 0, estimatedClosingCosts: 0, estimatedSellerProceeds: Number(p) })),
  marketing_plan: { comingSoonStrategy: "Coming Soon for a week while photos are finished.", photographyPlan: "Professional photography and a floor plan.", digitalChannels: ["MLS", "Instagram"], printChannels: [], mlsHighlights: [], predictedDom: 24 },
  slide_deck: [{ title: "Your home", layout: "title", content: {} }], packet_document_id: null, built_at: iso(-24), created_at: iso(-24), status: "ready", delivery_approved_at: null, ...over })
const kEvent = (id: string, c: string, type: string, over: Row = {}): Row => ({ id, brokerage_id: B1, event_type: type, status: "confirmed", entity_type: "contact", entity_id: c, agent_user_id: U_AGENT, start_at: K_APPT, timezone_name: "America/Chicago", location: null, metadata: {}, ...over })
const kContact = (id: string, n: number, over: Row): Row => ({ id, contact_id: K(100 + n), brokerage_id: B1, agent_id: A1, email: `k${n}@home.test`, email_opt_out: false, email_unsubscribed: false, opted_out_at: null, deleted_at: null, dnc_status: false, ...over })
function kitWorld(): MemClient {
  return memSupabase({
    brokerages: [{ id: B1, name: "Harbour & Co.", primary_color: "#1f3a5f", license_number: "BK3001", license_state: "FL" }, { id: B2, name: "Second Realty" }],
    users: [{ id: U_AGENT, brokerage_id: B1, user_type: "agent", status: "active", first_name: "Dana", last_name: "Reyes", email: "dana@harbour.test", phone: "555-0100", location_id: null, deleted_at: null }],
    agents: [{ id: A1, user_id: U_AGENT, brokerage_id: B1, team_id: null, is_active: true, license_number: "SL0012345", license_state: "FL", location_id: null }],
    teams: [], agent_licenses: [], organization_members: [], brand_voice_profile: [], locations: [], global_settings: [], brokerage_brand_settings: [], team_members: [],
    contacts: [
      kContact(C_K, 1, { first_name: "Jane", last_name: "Example", contact_type: "seller", address: "12 Example Oak Street", city: "Pace", state: "FL", zip_code: "32571" }),
      kContact(C_K2, 2, { first_name: "Ruth", last_name: "Sample", contact_type: "seller", address: "4 Sample Pine Court", city: "Milton", state: "FL", zip_code: "32570" }),
      kContact(C_KB, 3, { first_name: "Sam", last_name: "Buyer", contact_type: "buyer", city: "Pace", property_type: "single_family", beds: 3, baths: 2, budget_min: 350000, budget_max: 450000, timeline: "3-6_months", motivation_type: "growing_family" }),
      kContact(C_KB2, 4, { first_name: "Alex", last_name: "Cash", contact_type: "buyer", city: "Milton", property_type: "condo", beds: 2, baths: 2, budget_min: null, budget_max: 300000, timeline: "immediate", motivation_type: "downsizing" }),
    ],
    calendar_events: [kEvent(E_K, C_K, "listing_appointment"), kEvent(E_K2, C_K, "listing_appointment"), kEvent(E_K3, C_K2, "listing_appointment"), kEvent(E_KB, C_KB, "buyer_consultation"), kEvent(E_KB2, C_KB2, "buyer_consultation"), kEvent(E_KX, C_KB, "listing_appointment")],
    listing_presentations: [
      kPres(P_K, C_K, E_K), kPres(P_K2, C_K2, E_K3, { property_address: "4 Sample Pine Court, Milton, FL", cma_low_value: 288000, cma_mid_value: 301500, cma_high_value: 315000 }),
      kPres(P_KB, C_KB, E_KB, { presentation_type: "buyer_consultation", property_address: null, cma_low_value: null, cma_mid_value: null, cma_high_value: null, net_sheet: null, marketing_plan: null }),
      kPres(P_KB2, C_KB2, E_KB2, { presentation_type: "buyer_consultation", property_address: null, cma_low_value: null, cma_mid_value: null, cma_high_value: null, net_sheet: null, marketing_plan: null }),
    ],
    seller_intakes: [{ ...intake(K(40), B1, C_K, K_ANSWERS), calendar_event_id: E_K }, { ...intake(K(41), B1, C_K2, K2_ANSWERS), calendar_event_id: E_K3 }],
    cma_reports: [{ id: CMA_K, brokerage_id: B1, contact_id: C_K, property_address: "12 Example Oak Street, Pace, FL", comparable_count: 3, created_at: iso(-48), expires_at: iso(24 * 30) }],
    cma_comparables: [1, 2, 3].map((n) => ({ id: K(50 + n), cma_id: CMA_K, address: `${n * 7} Example Birch Lane`, status: "closed", sale_price: 420000 + n * 9000, list_price: null, adjusted_price: 424000 + n * 9000, sale_date: iso(-24 * 30 * n).slice(0, 10), days_on_market: 12 * n, source_provider: "rentcast", bedrooms: 3, bathrooms: 2, square_feet: 1800 })),
    buyer_financial_profiles: [
      { id: K(60), brokerage_id: B1, contact_id: C_KB, finance_type: "fha", is_cash_buyer: false, pre_approval_amount: 420000, pre_approval_lender: "Example Lending", pre_approval_expires_at: iso(24 * 60).slice(0, 10), down_payment_percent: 3.5, letter_type: "pre_approval", verified: true },
      { id: K(61), brokerage_id: B1, contact_id: C_KB2, finance_type: "cash", is_cash_buyer: true, pre_approval_amount: null, pre_approval_lender: null, pre_approval_expires_at: null, down_payment_percent: null, letter_type: null, verified: false },
    ],
    buyer_broker_agreements: [{ id: K(62), brokerage_id: B1, buyer_contact_id: C_KB, agreement_type: "exclusive", status: "active", effective_date: iso(-24 * 3).slice(0, 10), expiration_date: iso(24 * 180).slice(0, 10), commission_payer: "either", commission_percentage: 2.5, commission_flat_amount: null, created_at: iso(-72) }],
    saved_properties: [
      ...[389000, 415000, 465000].map((p, i) => ({ id: K(70 + i), brokerage_id: B1, contact_id: C_KB, city: "Pace", bedrooms: 3, bathrooms: 2, list_price: p, property_type: "single_family", interest_level: i === 1 ? "favorite" : "interested", last_verified_source: "idx_mls", dismissed: false })),
      { id: K(73), brokerage_id: B1, contact_id: C_KB, city: "Pace", bedrooms: 4, bathrooms: 3, list_price: 999000, property_type: "single_family", interest_level: null, last_verified_source: "idx_mls", dismissed: true },
      { id: K(74), brokerage_id: B1, contact_id: C_KB2, city: "Milton", bedrooms: 2, bathrooms: 2, list_price: 279000, property_type: "condo", interest_level: "favorite", last_verified_source: "tenant_listing", dismissed: false },
    ],
    tours: [{ id: K(80), brokerage_id: B1, contact_id: C_KB, tour_date: iso(24 * 16).slice(0, 10), status: "scheduled" }],
    workflow_runs: [], workflow_run_steps: [], lifecycle_events: [], valuation_requests: [], listings: [], documents: [], social_media_accounts: [], brokerage_settings: [],
    property_upgrades: [], generated_documents: [], qr_codes: [], marketing_asset_qr_links: [], agent_action_ledger: [], notifications: [], tasks: [], presentation_sections: [], ai_video_projects: [], remotion_composition_renders: [],
  }, { uuidIds: true })
}

async function main() {
  console.log(`wave159-d guard — ROOT=${ROOT}`)
  G.__W159D.mem = world()
  const svc = () => G.__W159D.service()
  const SU = await tryLoad("lib/cma/seller-upgrades.ts")
  const drip = await tryLoad("lib/listing-presentation/section-drip.ts")
  const pp = await tryLoad("lib/listing-presentation/presell-policy.ts")
  const appt = await tryLoad("lib/home-value/listing-appointment.ts")
  const host = await tryLoad("lib/remotion/media-host.ts")
  const render = await tryLoad("lib/listing-presentation/section-render.ts")
  const kit = await tryLoad("lib/listing-presentation/meeting-kit.ts")
  const est = await tryLoad("lib/offers/net-sheet-calc.ts")

  // ═══ T32 — the seven-full-day booking ══════════════════════════════════════════════════════════════════════════════════
  section("T32 · a seller listing appointment is booked at least seven FULL days out")
  if (!fn(appt, "decideListingAppointmentBooking")) check("T32 — the one booking policy exists", false)
  else {
    const d8 = appt.decideListingAppointmentBooking({ startAt: at(24 * 9), now: NOW, timeZone: "America/Chicago" })
    const d5 = appt.decideListingAppointmentBooking({ startAt: at(24 * 5), now: NOW, timeZone: "America/Chicago" })
    check("T32 POSITIVE — nine days out is a STANDARD booking with the full programme", d8.ok === true && d8.mode === "standard" && d8.fullProgrammeAvailable === true && appt.LISTING_APPOINTMENT_MIN_FULL_DAYS === 7, d8)
    check("T32 NEGATIVE — five days out with no exception is REFUSED with the short-notice code (never silently booked)", d5.ok === false && d5.code === "short_notice_requires_exception", d5)
  }

  // ═══ T33 — the short-notice exception ══════════════════════════════════════════════════════════════════════════════════
  section("T33 · short notice: an honest compressed journey, only on the agent's recorded exception — never seven emails at once")
  if (fn(appt, "decideListingAppointmentBooking")) {
    const ex = appt.decideListingAppointmentBooking({ startAt: at(48), now: NOW, timeZone: "America/Chicago", allowException: true, exception: { acknowledgedByUserId: U_AGENT, initiatedBy: "seller", reason: "the seller travels next week" } })
    const sellerDoor = appt.decideListingAppointmentBooking({ startAt: at(48), now: NOW, timeZone: "America/Chicago", allowException: false, exception: { acknowledgedByUserId: U_AGENT, initiatedBy: "seller", reason: "x" } })
    check("T33 POSITIVE — the agent's complete exception books SHORT NOTICE and says the full programme is NOT available", ex.ok === true && ex.mode === "short_notice" && ex.fullProgrammeAvailable === false && ex.exception?.acknowledged_by_user_id === U_AGENT, ex)
    check("T33 NEGATIVE — a seller-facing door cannot carry the exception", sellerDoor.ok === false, sellerDoor)
  }
  if (fn(drip, "planPresentationSections")) {
    const base = { presentationId: P_Q, brokerageId: B1, contactId: C_Q, appointmentAt: iso(48), now: NOW }
    const unack = drip.planPresentationSections({ ...base, shortNoticeAcknowledged: false })
    const ack = drip.planPresentationSections({ ...base, shortNoticeAcknowledged: true })
    const sched = ack.filter((s: Row) => s.status === "scheduled")
    const times = sched.map((s: Row) => new Date(s.scheduled_for).getTime())
    check("T33 NEGATIVE — unacknowledged short notice schedules NOTHING (every part waits, saying why)", unack.length > 0 && unack.every((s: Row) => s.status === "pending"), unack.map((s: Row) => s.status))
    check("T33 POSITIVE — acknowledged: a compressed series, fewer than the full set, each at its own time ≥ 12h apart, all before the meeting's buffer",
      sched.length > 0 && sched.length < ack.length && new Set(times).size === times.length && times.every((t: number, i: number) => i === 0 || t - times[i - 1] >= 12 * 3_600_000 - 1) && times.every((t: number) => t <= at(48 - 12).getTime()), { n: sched.length, times: sched.map((s: Row) => s.scheduled_for) })
    check("[control] the at-once finder sees seven parts on one timestamp", new Set(Array(7).fill(NOW.getTime())).size === 1)
  } else check("T33 — the planner exists", false)

  // ═══ T34 — intake upgrades + correction ═══════════════════════════════════════════════════════════════════════════════
  section("T34 · the seller intake asks what makes the plan specific — with provenance — and a correction re-renders what has not gone out")
  if (!SU) check("T34 — the seller intake module exists", false)
  else {
    const keys = (SU.SELLER_INTAKE_QUESTIONS ?? []).map((q: Row) => q.key)
    const NEW = ["windows_year", "unusual_features", "home_story", "likely_objections", "buyer_constraints", "showing_preference"]
    const asks = (SU.SELLER_INTAKE_QUESTIONS ?? []).filter((q: Row) => NEW.includes(q.key)).map((q: Row) => String(q.ask))
    check("T34 POSITIVE — the intake asks the six new questions (windows, unusual features, the home's story, likely objections, buyer terms, showings), each in plain English",
      NEW.every((k) => keys.includes(k)) && asks.length === 6 && asks.every((a: string) => a.length > 12 && !/[a-z]+_[a-z]+/.test(a)), { keys, asks })
    const v = SU.validateSellerIntakeAnswers({ windows_year: 2021, home_story: "We rebuilt the porch", brokerage_id: B2 }, { now: NOW })
    const vBad = SU.validateSellerIntakeAnswers({ windows_year: 1492 }, { now: NOW })
    check("T34 NEGATIVE — a body cannot smuggle a tenant, and an impossible windows year is never stored (dropped and named)", v.ok && v.answers.windows_year === 2021 && v.dropped.includes("brokerage_id") && !("windows_year" in (vBad.ok ? vBad.answers : {})) && (vBad.ok === false || vBad.dropped.includes("windows_year")), { v, vBad })
  }

  // ═══ T36 — the creativity gate (materialize) ══════════════════════════════════════════════════════════════════════════
  section("T36 · a meaningful deck: three different, evidenced insights about THIS seller — or a shorter high-value packet and a request")
  const gate = fn(SU, "arbitrateSellerInsights")
  if (!gate) check("T36 — the creativity gate exists (lib/cma/seller-upgrades.ts arbitrateSellerInsights; absent at base)", false)
  else {
    const facts = (answers: Row) => ({ answers, upgrades: [], upgradesBasis: "not_answered" })
    const rich = gate(facts(RICH_ANSWERS), { now: NOW })
    const thin = gate(facts({ biggest_worry: said("n/a"), home_story: said("none"), preferred_timing: said("1-3_months") }), { now: NOW })
    const twice = gate(facts({ biggest_worry: said("The porch"), home_story: said("The porch") }), { now: NOW })
    check("T36 POSITIVE — a seller who told us their timing, worry, story and systems: verdict FULL, ≥3 distinct kinds, each insight with its evidence and what it changes",
      rich.verdict === "full" && new Set(rich.insights.map((i: Row) => i.kind)).size >= 3 && rich.insights.every((i: Row) => i.evidence && i.implication) && rich.missing.length === 0, rich)
    check("T36 NEGATIVE — filler answers ('n/a', 'none') count for nothing: verdict SHORTER, the missing questions in plain words", thin.verdict === "shorter" && thin.insights.length === 1 && thin.missing.length >= 3 && thin.missing.every((m: string) => !/\b[a-z]+_[a-z]+\b/.test(m)), thin)
    check("T36 NEGATIVE — the same words given twice are ONE insight, never two", twice.insights.length === 1, twice.insights)
  }
  if (!fn(drip, "materializePresentationSections")) check("T36 — the drip materializer exists", false)
  else {
    const mThin = await drive(() => drip.materializePresentationSections(P_THIN, svc()))
    const mRich = await drive(() => drip.materializePresentationSections(P_RICH, svc()))
    const thin = rowsOf(P_THIN), rich = rowsOf(P_RICH)
    const held = thin.filter((s) => s.body?.plan?.state === "held_needs_seller_facts")
    // WAVE 159 (round Y, lane Y1B — addendum §1B "seller intake is a bonus, NOT a dependency", §1D "may not skip required content from
    // the deck"). This read "the series goes SHORTER (five parts scheduled) and the rest are HELD". Held now, no weaker in spirit:
    // a seller we know nothing about still gets EVERY part planned and scheduled — none held for answers — while the verdict and
    // the missing questions stay on the packet (information for the agent's task, never a gate).
    check("T36 NEGATIVE (red at base) — a seller we know nothing about: NO part is held for their answers — all seven are scheduled — and the packet still says what is missing (information, not a gate)",
      thin.length === 7 && held.length === 0 && thin.every((s) => s.status === "scheduled") && mThin.r?.creativity?.verdict === "shorter" && (mThin.r?.creativity?.missing?.length ?? 0) > 0, { statuses: thin.map((s) => [s.section_key, s.status, s.body?.plan?.state]), r: mThin.r ?? mThin.threw })
    check("T36 POSITIVE — the seller who answered gets the full seven, every part scheduled", rich.length === 7 && rich.every((s) => s.status === "scheduled") && mRich.r?.creativity?.verdict === "full", { n: rich.length, r: mRich.r?.creativity })
    const chain = src("lib/workflow-orchestrator/chains/listing-appt-prep.ts")
    check("T36 — the booking chain files the missing-information request when the gate says shorter (one presell evidence task, stripped source)", /syncEvidenceTask\([\s\S]{0,800}surface:\s*"presell"/.test(chain) && /creativity\.missing/.test(chain))
    if (fn(kit, "syncEvidenceTask")) {
      const t1 = await drive(() => kit.syncEvidenceTask(svc(), { brokerageId: B1, presentationId: P_THIN, contactId: C_THIN, agentId: A1, address: "742 Evergreen Ter", asks: ["When would you like to move?"], met: false, now: NOW, surface: "presell" }))
      const t2 = await drive(() => kit.syncEvidenceTask(svc(), { brokerageId: B1, presentationId: P_THIN, contactId: C_THIN, agentId: A1, address: "742 Evergreen Ter", asks: ["When would you like to move?"], met: false, now: NOW, surface: "presell" }))
      const tasks = T("tasks").filter((t) => (t.tags ?? []).includes(`presell_insights:${P_THIN}`))
      check("T36 POSITIVE — ONE missing-information task for the agent (a re-run never opens a second), in plain words", t1.r?.action === "created" && t2.r?.action === "none" && tasks.length === 1 && /shorter set/.test(String(tasks[0]?.description)), { t1: t1.r ?? t1.threw, t2: t2.r, n: tasks.length })
    } else check("T36 — the presell evidence task is reachable (meeting-kit syncEvidenceTask exported)", false)

    // ═══ T35 — one snapshot, its provenance on every output ════════════════════════════════════════════════════════════
    section("T35 · ONE source snapshot: every part is stamped with the packet version it was built from")
    const ver = fn(drip, "presentationPacketVersion")
    if (!ver) check("T35 — the packet version exists (absent at base)", false)
    else {
      const pRow = T("listing_presentations").find((p) => p.id === P_RICH)!
      const want = ver({ presentationType: "listing", slideDeck: pRow.slide_deck, intakeAnswers: RICH_ANSWERS })
      check("T35 POSITIVE — every part of the series carries the SAME packet version (deck + the seller's answers) and its deck kind", rich.length === 7 && rich.every((s) => s.body?.packet?.version === want && s.body?.packet?.deck === "listing"), { want, got: rich.map((s) => s.body?.packet?.version) })
      const again = ver({ presentationType: "listing", slideDeck: JSON.parse(JSON.stringify(pRow.slide_deck)), intakeAnswers: Object.fromEntries(Object.entries(RICH_ANSWERS).reverse()) })
      const moved = ver({ presentationType: "listing", slideDeck: pRow.slide_deck, intakeAnswers: { ...RICH_ANSWERS, biggest_worry: said("The roof inspection") } })
      check("T35 NEGATIVE — a re-serialised snapshot is NOT a new version; a corrected answer IS", again === want && moved !== want, { want, again, moved })
    }
    if (fn(kit, "netSheetInput") && est) {
      const facts = (builtAt: string | null): Row => ({ brokerageId: B1, runId: null, principalUserId: U_AGENT, contactName: "Sam Seller", appointment: { at: iso(192), zone: "America/Chicago", zoneSource: "booking", status: "scheduled", calendarEventId: E_RICH },
        presentation: { id: P_RICH, state: "FL", cma_mid_value: 432500, built_at: builtAt, created_at: builtAt, property_address: "742 Evergreen Ter, Pace FL", property_data: { county: "Santa Rosa" }, contact_id: C_RICH,
          net_sheet: [["conservative", 410000], ["target", 432500], ["aspirational", 455000]].map(([pp2, p]) => ({ pricePoint: pp2, listPrice: p, estimatedCommission: 0, estimatedClosingCosts: 5000, estimatedSellerProceeds: Number(p) - 5000 })) },
        cma: { report: null, comps: [], notes: [], engineError: null }, packet: null, upgrades: [], channels: { social: [], idxConnected: false, publicSlug: null }, property: { beds: 3, baths: 2, sqft: 1800, yearBuilt: 2004, sourceNote: "County public record", isEstimate: false, source: "public_record" } })
      const brand = { primaryColor: "#1f3a5f", brokerageName: "Harbour & Co.", agentName: "Dana Reyes", agentPhone: "555-0100", agentEmail: "dana@harbour.test", licenseLine: "License #SL0012345 (FL)", showEhoMark: true }
      const ok = kit.netSheetInput(facts(iso(-2)), brand)
      const noDate = kit.netSheetInput(facts(null), brand)
      const slide = ok.ok ? ok.input.slides.find((s: Row) => /Localized closing-cost estimate/.test(String(s.title))) : null
      const text = slide ? slide.bullets.join("\n") : ""
      const disclaimer = fn(est, "estimateDisclaimer") ? est.estimateDisclaimer("sellerNetSheet", {}).display : "__none__"
      check("T35 POSITIVE (red at base) — the meeting pack's net sheet prints the 159C producer's estimate (called, not recomputed): its rows, its total, its named sources and its own disclaimer",
        !!slide && /Florida documentary stamp tax/.test(text) && /Estimated seller closing costs/.test(text) && /source: /.test(text) && text.includes(String(disclaimer).slice(0, 60)) && ok.sources.some((s: string) => /closing-cost estimate/.test(s)), { title: slide?.title, text: text.slice(0, 500) })
      check("T35 NEGATIVE — no code path or internal key reaches the seller (159C's file names are dropped), and a sheet with no build date says the estimate is missing instead of dating it today",
        !/lib\//.test(text) && !/\b[a-z]+_[a-z]+\b/.test(text.replace(/https?:\S+/g, "")) && noDate.ok === true && noDate.missing.some((m: string) => /closing-cost estimate/.test(m)) && !noDate.input.slides.some((s: Row) => /Localized closing-cost estimate/.test(String(s.title))), { missing: noDate.ok ? noDate.missing : noDate })
    } else check("T35 — the meeting pack's net-sheet builder and the 159C producer are loadable", false)

    // ═══ T45 — the buyer path ══════════════════════════════════════════════════════════════════════════════════════════
    section("T45 · buyer representation: its own deck and chapters, ZERO CMA reel, ZERO seller series — routed by the row, not a name")
    const reelsBefore = G.__W159D.reelCalls.length
    const mBuy = await drive(() => drip.materializePresentationSections(P_BUY, svc()))
    const buy = rowsOf(P_BUY)
    const buyerKeys = (await tryLoad("lib/buyer-consultation/consultation-render.ts"))?.BUYER_SECTION_SEQUENCE?.map((s: Row) => s.key) ?? ["__none__"]
    check("T45 NEGATIVE (red at base) — a buyer consultation materialized WITHOUT the caller naming it gets the buyer chapters, no seller part, and NO market-analysis reel is queued",
      buy.length === buyerKeys.length && buy.every((s) => buyerKeys.includes(s.section_key)) && !buy.some((s) => ["cma", "market"].includes(s.section_key)) && G.__W159D.reelCalls.length === reelsBefore && G.__W159D.buyerRenders.includes(P_BUY) && buy.every((s) => s.body?.packet?.deck === "buyer_consultation"), { keys: buy.map((s) => s.section_key), reels: G.__W159D.reelCalls.length - reelsBefore, r: mBuy.r ?? mBuy.threw })
    check("T45 POSITIVE — the listing presentation's enrollment DID queue its one meeting reel (the finder sees a reel)", G.__W159D.reelCalls.some((c: Row) => c.entityId === P_RICH), G.__W159D.reelCalls.map((c: Row) => c.entityId))
    if (render) {
      const rr = await drive(() => render.renderSectionsForPresentation(P_BUY, svc()))
      const mr = fn(render, "renderMeetingCmaReelForPresentation") ? await drive(() => render.renderMeetingCmaReelForPresentation(P_BUY, svc())) : { r: null }
      check("T45 NEGATIVE (red at base) — the seller producers REFUSE a buyer row themselves: no section reel, no market-analysis reel", rr.r?.refused === 1 && rr.r?.rendered === 0 && mr.r?.ok === false && G.__W159D.reelCalls.length === reelsBefore, { rr: rr.r ?? rr.threw, mr: mr.r })
    }
    // A listing-stamped part on a buyer consultation is never sent (wrong deck).
    T("presentation_sections").push({ id: u("7", 1), presentation_id: P_BUY, brokerage_id: B1, contact_id: C_BUY, section_key: "cma", section_order: 99, title: "Your market analysis", body: { packet: { version: "x", deck: "listing" } }, channel: "email", price_withheld: true, status: "scheduled", scheduled_for: iso(-1) })
    T("listing_presentations").find((p) => p.id === P_BUY)!.delivery_approved_at = iso(-1)
    for (const s of rowsOf(P_BUY)) if (s.section_key !== "cma") s.scheduled_for = iso(500)
    G.__W159D.sends = []
    const tb = await drive(() => drip.deliverDueSections({ probeFetch: SIMULATED_PLAYBACK, now: NOW, decide: deliverAll }, svc()))
    check("T45 NEGATIVE (red at base) — a seller part riding a buyer consultation is held as the WRONG DECK and nothing is sent", tb.r?.wrongDeck === 1 && G.__W159D.sends.length === 0 && rowsOf(P_BUY).find((s) => s.section_key === "cma")?.status === "scheduled", { r: tb.r ?? tb.threw, sends: G.__W159D.sends.length })
    T("listing_presentations").find((p) => p.id === P_BUY)!.delivery_approved_at = null

    // ═══ T37 / T38 / T39 — the series goes out ═════════════════════════════════════════════════════════════════════════
    section("T37 · T38 · T39 — the approved chapter clip of THAT deck, a playable link with its transcript, a receipt naming what comes next")
    const pRich = T("listing_presentations").find((p) => p.id === P_RICH)!
    pRich.delivery_approved_at = iso(-1)
    for (const s of rowsOf(P_RICH)) s.scheduled_for = s.section_order === 0 ? iso(-1) : s.scheduled_for
    const intro = rowsOf(P_RICH)[0]
    intro.body = { ...intro.body, chapter_video: { ai_video_project_id: V_OK, chapter_index: 0, chapter_title: "Meet Dana" } }
    G.__W159D.sends = []
    const t1 = await drive(() => drip.deliverDueSections({ probeFetch: SIMULATED_PLAYBACK, now: NOW, decide: deliverAll }, svc()))
    const mail = G.__W159D.sends.find((m: Row) => m.to === "seller1@home.test")
    const rec = rowsOf(P_RICH)[0].body?.email_delivery
    const packetUrl = fn(pp, "sellerDigitalPacketUrl") ? pp.sellerDigitalPacketUrl(ORIGIN, P_RICH) : "__none__"
    check("T38 POSITIVE (red at base) — the email carries the playable clip AND the words of the video under it; the receipt says the transcript rode, from the chapter script, captions on",
      !!mail && String(mail.html).includes("meet-dana.mp4") && /The words of this video/.test(String(mail.html)) && String(mail.html).includes("back porch you rebuilt") && rec?.transcript?.included === true && rec?.transcript?.source === "chapter_script" && rec?.transcript?.captions === true, { rec, sends: G.__W159D.sends.length, r: t1.r ?? t1.threw })
    check("T38 POSITIVE (red at base) — the button opens the seller's ONE digital packet page, and the receipt names it", rec?.portal_url === packetUrl && String(mail?.html ?? "").includes(packetUrl), { portal: rec?.portal_url, packetUrl })
    const second = rowsOf(P_RICH)[1]
    check("T39 POSITIVE (red at base) — the durable receipt names the NEXT trigger: the next part and when it is planned", rec?.next_trigger?.kind === "next_part" && rec.next_trigger.section_key === second.section_key && rec.next_trigger.scheduled_for === second.scheduled_for, rec?.next_trigger)
    check("T35 POSITIVE — the receipt records the packet version the part was sent from (the same snapshot)", rec?.packet_version === intro.body?.packet?.version && typeof rec?.packet_version === "string", rec?.packet_version)
    const full = rowsOf(P_RICH).map((s) => new Date(s.scheduled_for).getTime())
    check("T39 POSITIVE — the full timed drip: seven parts, strictly in order, ≥ 12h apart, the last before the meeting's buffer", full.length === 7 && full.slice(1).every((t, i) => i === 0 || t - full[i] >= 12 * 3_600_000 - 1) && full.every((t) => t <= at(APPT_H - 12).getTime()), rowsOf(P_RICH).map((s) => s.scheduled_for))
    // The LAST part: everything else already went → terminal outcome.
    for (const s of rowsOf(P_RICH).slice(1, 6)) { s.status = "delivered"; s.delivered_at = iso(-2) }
    const last = rowsOf(P_RICH)[6]; last.scheduled_for = iso(-1)
    G.__W159D.sends = []
    // WAVE 159 (Y1B — G159-N05 "never more than one chapter message per seller per day"): this seller already received the first
    // part today, so the last one is sent on their NEXT day (a tick today holds it — asserted in scripts/wave159-y1b-guard.ts).
    await drive(() => drip.deliverDueSections({ probeFetch: SIMULATED_PLAYBACK, now: at(24), decide: deliverAll }, svc()))
    const lastRec = rowsOf(P_RICH)[6].body?.email_delivery
    check("T39 POSITIVE (red at base) — the last clip before the appointment is a TERMINAL outcome on its receipt, with the appointment time", lastRec?.next_trigger?.kind === "terminal" && lastRec.next_trigger.outcome === "last_part_before_appointment" && lastRec.next_trigger.appointment_at === pRich.appointment_at, lastRec?.next_trigger)
    check("T38 NEGATIVE — a touch with no video claims no transcript (nothing printed, the reason on the receipt)", lastRec?.transcript?.included === false && !/The words of this video/.test(String(G.__W159D.sends[0]?.html ?? "")), lastRec?.transcript)

    // "A 'video queued' is not playable" — a still-generating clip never rides and its script never prints.
    const pQ = T("listing_presentations").find((p) => p.id === P_Q)!
    await drive(() => drip.materializePresentationSections(P_Q, svc()))
    pQ.delivery_approved_at = iso(-1)
    for (const s of rowsOf(P_Q)) s.scheduled_for = s.section_order === 0 ? iso(-1) : iso(500)
    rowsOf(P_Q)[0].body = { ...rowsOf(P_Q)[0].body, chapter_video: { ai_video_project_id: V_QUEUED, chapter_index: 0, chapter_title: "Meet Dana" } }
    G.__W159D.sends = []
    await drive(() => drip.deliverDueSections({ probeFetch: SIMULATED_PLAYBACK, now: NOW, decide: deliverAll }, svc()))
    const qMail = G.__W159D.sends.find((m: Row) => m.to === "seller6@home.test")
    const qRec = rowsOf(P_Q)[0].body?.email_delivery
    check("T38 NEGATIVE — a QUEUED clip is not playable: it does not ride, no 'video sent' is claimed, and its script is never printed as a transcript",
      !String(qMail?.html ?? "").includes("QUEUED-SCRIPT") && qRec?.video?.verified_playable !== true && qRec?.transcript?.included !== true, { qRec, sent: !!qMail })

    // ═══ T34 / T37 — a corrected answer rebuilds the parts that have not gone out; an old clip never rides ═══════════════
    section("T34 · T37 — a corrected answer: unsent parts rebuilt from the new snapshot, the clip recorded from the old one never sent")
    await drive(() => drip.materializePresentationSections(P_FIX, svc()))
    const pFix = T("listing_presentations").find((p) => p.id === P_FIX)!
    pFix.delivery_approved_at = iso(-1)
    for (const s of rowsOf(P_FIX)) s.scheduled_for = s.section_order === 0 ? iso(-1) : iso(500)
    rowsOf(P_FIX)[0].body = { ...rowsOf(P_FIX)[0].body, chapter_video: { ai_video_project_id: V_OK, chapter_index: 0, chapter_title: "Meet Dana" } }
    const oldVer = rowsOf(P_FIX)[0].body?.packet?.version
    const fixIntake = T("seller_intakes").find((r) => r.contact_id === C_FIX)!
    const corr = SU ? await drive(() => SU.recordSellerIntakeAnswers(svc(), { target: { brokerageId: B1, intakeId: fixIntake.id }, speaker: "agent", speakerUserId: U_AGENT, door: "agent_calendar", answers: { biggest_worry: "The roof inspection" }, now: NOW })) : { r: null }
    G.__W159D.sends = []; G.__W159D.sectionRenders = []
    const tf = await drive(() => drip.deliverDueSections({ probeFetch: SIMULATED_PLAYBACK, now: NOW, decide: deliverAll }, svc()))
    const fixed = rowsOf(P_FIX)
    check("T34 NEGATIVE (red at base) — after the agent's correction, the stale part is NOT sent: it is rebuilt (new version, re-rendered) and the agent is told",
      corr.r?.ok === true && tf.r?.staleRebuilt >= 1 && !G.__W159D.sends.some((m: Row) => m.to === "seller3@home.test") && fixed.every((s) => s.status !== "delivered") && fixed[0].body?.packet?.version !== oldVer && fixed[0].body?.packet?.rebuilt_from === oldVer && G.__W159D.sectionRenders.includes(P_FIX) && T("notifications").some((n) => n.type === "prelisting_presell_rebuilt" && n.entity_id === P_FIX && n.user_id === U_AGENT),
      { r: tf.r ?? tf.threw, corr: corr.r, v: [oldVer, fixed[0].body?.packet] })
    check("T37 NEGATIVE (red at base) — the avatar clip recorded from the old snapshot is unlinked (kept on the row, said) — never silently dropped, never sent", !fixed[0].body?.chapter_video && fixed[0].body?.chapter_video_superseded?.ai_video_project_id === V_OK && /earlier version/.test(String(T("notifications").find((n) => n.entity_id === P_FIX)?.body)), fixed[0].body)
    check("T34 POSITIVE — the agent's correction is attributed (agent, door, when) and the seller's own answer survives on its history", fixIntake.answers.biggest_worry?.said_by === "agent" && fixIntake.answers.biggest_worry?.history?.[0]?.said_by === "seller", fixIntake.answers.biggest_worry)
    G.__W159D.sends = []
    await drive(() => drip.deliverDueSections({ probeFetch: SIMULATED_PLAYBACK, now: NOW, decide: deliverAll }, svc()))
    const fixMail = G.__W159D.sends.find((m: Row) => m.to === "seller3@home.test")
    check("T37 POSITIVE — the next tick sends the rebuilt part from the CURRENT snapshot, without the old clip", !!fixMail && !String(fixMail.html).includes("meet-dana.mp4") && rowsOf(P_FIX)[0].body?.email_delivery?.packet_version === rowsOf(P_FIX)[0].body?.packet?.version, { sent: !!fixMail })

    // ═══ T36 — the held parts come back once the seller answers ══════════════════════════════════════════════════════
    if (SU && fn(drip, "rebuildStaleSections")) {
      T("seller_intakes").push(intake(u("6", 2), B1, C_THIN, RICH_ANSWERS))
      // A part an EARLIER plan held for the seller's answers (rows written before addendum §1B) is released — no new plan writes the hold.
      for (const r of rowsOf(P_THIN).slice(-2)) { r.status = "pending"; r.body = { ...r.body, plan: { state: "held_needs_seller_facts", reason: "written by an earlier plan" } } }
      const rb = await drive(() => drip.rebuildStaleSections(P_THIN, svc(), { now: NOW }))
      const after = rowsOf(P_THIN)
      check("T36 POSITIVE — a part an earlier plan held for the seller's answers is RELEASED onto the remaining runway (scheduled before the meeting)",
        rb.r?.released === 2 && after.filter((s) => s.status === "scheduled").length === 7 && !after.some((s) => s.body?.plan?.state === "held_needs_seller_facts"), { rb: rb.r ?? rb.threw, st: after.map((s) => s.status) })
    } else check("T36 — the rebuild/release door exists (absent at base)", false)

    // ═══ T40 / T41 — cancellation and reschedule ═════════════════════════════════════════════════════════════════════
    section("T40 · T41 — cancellation suppresses every unsent part; a reschedule re-plans only what may go")
    // Fresh held set: a second thin presentation for the reschedule.
    const P_THIN2 = u("f", 9)
    T("listing_presentations").push({ ...T("listing_presentations").find((p) => p.id === P_THIN)!, id: P_THIN2, contact_id: u("c", 9), appointment_id: null, delivery_approved_at: null })
    T("contacts").push({ id: u("c", 9), brokerage_id: B1, email: "seller9@home.test", email_opt_out: false, email_unsubscribed: false, opted_out_at: null, deleted_at: null, dnc_status: false })
    await drive(() => drip.materializePresentationSections(P_THIN2, svc()))
    const rp = await drive(() => drip.replanOutstandingSections(P_THIN2, iso(APPT_H + 96), svc(), { now: NOW }))
    const re = rowsOf(P_THIN2)
    check("T41 NEGATIVE (red at base) — a reschedule holds no part for the seller's answers either (addendum §1B): every part is re-planned, none left pending for them", re.filter((s) => s.body?.plan?.state === "held_needs_seller_facts").length === 0 && re.every((s) => s.status === "scheduled"), { rp: rp.r, st: re.map((s) => [s.section_key, s.status, s.body?.plan?.state]) })
    check("T41 POSITIVE — the parts are re-planned onto the NEW date (later than before, before the new meeting)", rp.r?.ok === true && rp.r.replanned === 7 && re.filter((s) => s.status === "scheduled").every((s) => new Date(s.scheduled_for).getTime() <= at(APPT_H + 96 - 12).getTime()) && re.some((s) => s.status === "scheduled" && new Date(s.scheduled_for).getTime() > at(APPT_H - 12).getTime()), rp.r)
    const wd = await drive(() => drip.withdrawOutstandingSections(P_THIN2, "appointment_cancelled", svc(), { now: NOW }))
    check("T40 NEGATIVE — a cancellation withdraws EVERY unsent part, the held ones too, with the reason; none stays scheduled", wd.r?.ok === true && rowsOf(P_THIN2).every((s) => s.status === "pending" && s.body?.plan?.state === "withdrawn_cancelled" && s.body?.plan?.reason === "appointment_cancelled"), wd.r)
    const delivered = rowsOf(P_RICH).filter((s) => s.status === "delivered").length
    const wd2 = await drive(() => drip.withdrawOutstandingSections(P_RICH, "appointment_cancelled", svc(), { now: NOW }))
    check("T40 POSITIVE — a part already SENT keeps its receipt (preserved, never rewritten)", wd2.r?.preserved >= delivered && rowsOf(P_RICH).filter((s) => s.status === "delivered").length === delivered, wd2.r)

    // ═══ one series per appointment ══════════════════════════════════════════════════════════════════════════════════
    section("PRE-SEND · one series per appointment (until the owner's unique key m1354 is applied, the sender enforces it)")
    await drive(() => drip.materializePresentationSections(P_DUP1, svc()))
    await drive(() => drip.materializePresentationSections(P_DUP2, svc()))
    for (const p of [P_DUP1, P_DUP2]) T("listing_presentations").find((x) => x.id === p)!.delivery_approved_at = iso(-1)
    rowsOf(P_DUP1)[0].status = "delivered"; rowsOf(P_DUP1)[0].delivered_at = iso(-3)
    for (const s of rowsOf(P_DUP2)) s.scheduled_for = s.section_order === 0 ? iso(-1) : iso(500)
    for (const s of rowsOf(P_DUP1)) if (s.status !== "delivered") s.scheduled_for = iso(500)
    G.__W159D.sends = []
    const td = await drive(() => drip.deliverDueSections({ probeFetch: SIMULATED_PLAYBACK, now: NOW, decide: deliverAll }, svc()))
    check("NEGATIVE (red at base) — a SECOND released series for the same appointment never sends (counted not releasable)", !G.__W159D.sends.some((m: Row) => m.to === "seller5@home.test") && rowsOf(P_DUP2)[0].status === "scheduled" && td.r?.notReleasable >= 1, { r: td.r ?? td.threw })
    const mig = existsSync(join(ROOT, "supabase/migrations")) ? (await import("node:fs")).readdirSync(join(ROOT, "supabase/migrations")).find((f) => /one-presell-reel-per-section-and-appointment/.test(f)) : undefined
    const migText = mig ? readFileSync(join(ROOT, "supabase/migrations", mig), "utf8") : ""
    check("POSITIVE — the owner SQL packet for the unique keys exists, marked NOT APPLIED, with its pre-flight duplicate queries", /^-- OWNER SQL PACKET — NOT APPLIED — Wave 159/.test(migText) && (migText.match(/create unique index/g) ?? []).length === 3 && /PRE-FLIGHT/.test(migText), mig)
  }

  // ═══ T42 — box kit AND digital, one QR destination ═════════════════════════════════════════════════════════════════
  section("T42 · the physical box AND the digital series — the box's printed QR opens the SAME seller packet the emails open")
  if (!fn(pp, "sellerDigitalPacketUrl") || !fn(pp, "planPrelistingBoxKit")) check("T42 — the one packet address and the box-kit planner exist (absent at base)", false)
  else {
    const dest = pp.sellerDigitalPacketUrl(ORIGIN, P_RICH)
    const on = { ...pp.resolvePresellPolicy({}).policy, boxKit: pp.resolveBoxKitPolicy({ enabled: true, max_usd_per_kit: 60, provider_contract_ref: "contract-1" }) }
    const calls: Row[] = []
    const provider = { key: "fixture_box_provider", contracted: true, quoteUsd: 42, ship: async (o: Row) => { calls.push(o); return { ok: true as const, orderId: "box-ord-1", carrierReceipt: null, tracking: null, chargedUsd: 41.5 } } }
    const appt2 = iso(24 * 14)
    const shipped = await pp.planPrelistingBoxKit({ brokerageId: B1, contactId: C_RICH, appointmentId: E_RICH, policy: on, verifiedAddress: true, appointmentAt: appt2, now: NOW, provider, qrDestination: dest })
    check("T42 POSITIVE (red at base) — the box ships with its printed QR pointed at the seller's digital packet — byte-identical to the email's button", shipped.mode === "ship" && calls.length === 1 && calls[0].qrDestination === dest && dest === `${ORIGIN}/portal/listing-plan/${P_RICH}`, { mode: shipped.mode, reasons: shipped.reasons, q: calls[0]?.qrDestination })
    const blind = await pp.planPrelistingBoxKit({ brokerageId: B1, contactId: C_RICH, appointmentId: E_RICH, policy: on, verifiedAddress: true, appointmentAt: appt2, now: NOW, provider, qrDestination: null })
    check("T42 NEGATIVE (red at base) — no packet page to point at → NO box (digital only, the reason said); nothing ordered", blind.mode === "digital" && blind.reasons.includes("box_kit_qr_destination_unknown") && calls.length === 1, { mode: blind.mode, reasons: blind.reasons })
    const claim = pp.boxKitDeliveryClaim({ orderId: "box-ord-1", carrierReceipt: null, deliveryScanAt: null })
    check("T42 NEGATIVE — an order with no carrier scan is never claimed delivered (no invented scan)", claim.state !== "delivered" && !/delivered$/.test(String(claim.state)), claim)
    check("[control] the dormant provider (none contracted) never ships", (await pp.planPrelistingBoxKit({ brokerageId: B1, contactId: C_RICH, appointmentId: E_RICH, policy: on, verifiedAddress: true, appointmentAt: appt2, now: NOW, qrDestination: dest })).mode === "digital")
    const chain = src("lib/workflow-orchestrator/chains/listing-appt-prep.ts")
    check("T42 — the booking chain hands the box-kit door THIS presentation's packet (enroll_drip / generate_presentation id) and the QR address comes from the ONE packet function (stripped source)",
      /planBoxKitForChain\([\s\S]{0,200}packet:\s*\{\s*presentationId:\s*packetPresentationId/.test(chain) && /sellerDigitalPacketUrl\(/.test(chain) && /qrDestination/.test(src("lib/listing-presentation/box-kit-order.ts")))
    check("T42 — the seller's other doors open the same address (prelisting delivery, the drip's email) — one function, no second spelling", /sellerDigitalPacketUrl/.test(src("lib/listing-presentation/prelisting-delivery.ts")) && /sellerDigitalPacketUrl/.test(src("lib/listing-presentation/section-drip.ts")))
  }

  // ═══ T43 — private seller reel ═════════════════════════════════════════════════════════════════════════════════════
  section("T43 · the seller's market-analysis reel (comparable addresses and prices) is PRIVATE; prices never ride a transcript")
  if (!fn(host, "renderHostBucketForPresentation")) check("T43 — the presentation host-bucket rule exists (absent at base)", false)
  else {
    check("T43 NEGATIVE (red at base) — the meeting CMA reel of a listing presentation is hosted in the PRIVATE bucket, never the public one", host.renderHostBucketForPresentation("listing_presentation", "CMAReel") === "personal-videos")
    check("T43 POSITIVE — a price-free section card keeps the public bucket the plan page plays (the rule is not a blanket move)", host.renderHostBucketForPresentation("listing_presentation", "ListingSectionReel") === "video-assets" && host.renderHostBucketForPresentation("video_project", "CMAReel") === "video-assets")
    check("T43 — the render coordinator asks the rule for every render (stripped source)", /renderHostBucketForPresentation\(/.test(code("lib/remotion/render-coordinator.ts")))
  }
  if (fn(drip, "composeSectionEmail")) {
    const e = drip.composeSectionEmail({ agentName: "Dana Reyes", brokerageName: "Harbour & Co.", propertyAddress: "742 Evergreen Ter", sectionTitle: "Your market", step: 2, totalSteps: 7, portalUrl: `${ORIGIN}/portal/listing-plan/${P_RICH}`, reel: { videoUrl: "https://bucket.test/m.mp4", thumbnailUrl: null }, transcript: "Homes near you sold for $612,345 last spring, and we will talk through what that means for yours at our meeting." })
    check("T43 NEGATIVE (red at base) — a price spoken in the narration is REDACTED from the printed transcript (figure finder)", /The words of this video/.test(e.html) && !mentionsFigure(e.html + e.text, /612,?345/), e.text.slice(0, 400))
    check("[control] the figure finder sees a figure in prose and is blind to minted ids", figureFinderControl() && mentionsFigure("sold for $612,345", /612,?345/))
  }

  // ═══ T44 — the printable pack ══════════════════════════════════════════════════════════════════════════════════════
  section("T44 · the printable meeting pack carries the ONE brand cascade's License # and the team, in the kit's one spelling")
  if (!fn(kit, "mergeKitBrand")) check("T44 — the kit brand merge exists (absent at base)", false)
  else {
    const raw = { primaryColor: "#1f3a5f", brokerageName: "Harbour & Co.", agentName: "Dana Reyes", agentPhone: null, agentEmail: null, licenseLine: "Brokerage License #BK3001 (FL)", showEhoMark: true }
    const agent = kit.mergeKitBrand(raw, { teamName: "The Reyes Team", display: { licenseLine: "FL License # SL0012345", brokerageLicenseLine: "FL License # BK3001" } })
    const office = kit.mergeKitBrand(raw, { teamName: null, display: { licenseLine: "FL License # OF7788", brokerageLicenseLine: "FL License # OF7788" } })
    const none = kit.mergeKitBrand(raw, { teamName: null, display: { licenseLine: null } })
    check("T44 POSITIVE (red at base) — the agent's licence from the cascade, spelled 'License #… (FL)', and the team printed beside the brokerage of record", agent.licenseLine === "License #SL0012345 (FL)" && agent.brokerageName === "The Reyes Team · Harbour & Co.", agent)
    check("T44 POSITIVE — an OFFICE-tier licensee prints as the firm's licence ('Brokerage License #')", office.licenseLine === "Brokerage License #OF7788 (FL)", office)
    check("T44 NEGATIVE — a cascade with no licence never blanks the printed one, and never abbreviates it", none.licenseLine === raw.licenseLine && !/\bLic\b|Licence/.test(JSON.stringify([agent, office, none])), none)
    check("T44 — the kit's default brand asks the ONE cascade (resolveBrandContext) — no second licence resolver (stripped source)", /resolveBrandContext\(/.test(code("lib/listing-presentation/meeting-kit.ts")) && /mergeKitBrand\(/.test(code("lib/listing-presentation/meeting-kit.ts")))
  }
  // DRIVEN: the kit's default brand on a world — the cascade prints a team only when it is NAMED, so the kit must name the agent's own
  // team (seen on the rendered pack: no team printed). Another tenant's team id on the agent row never prints that tenant's team.
  if (!fn(kit, "resolveMeetingKitBrand")) check("T44 POSITIVE — the kit's default brand can be driven (absent at base)", false)
  else {
    const TEAM_OWN = u("7", 1), TEAM_OTHER = u("7", 2)
    const brandWorld = (teamId: string | null) => memSupabase({
      brokerages: [{ id: B1, name: "Harbour & Co.", license_number: "BK3001", license_state: "FL", primary_color: "#1f3a5f" }, { id: B2, name: "Second Realty" }],
      users: [{ id: U_AGENT, brokerage_id: B1, user_type: "agent", first_name: "Dana", last_name: "Reyes", email: "dana@harbour.test", phone: null, location_id: null }],
      agents: [{ id: A1, user_id: U_AGENT, brokerage_id: B1, team_id: teamId, license_number: "SL0012345", license_state: "FL", location_id: null, is_active: true }],
      teams: [{ id: TEAM_OWN, brokerage_id: B1, name: "The Reyes Team" }, { id: TEAM_OTHER, brokerage_id: B2, name: "Second Realty Stars" }],
      locations: [], global_settings: [], brokerage_brand_settings: [], brand_voice_profile: [], agent_licenses: [], organization_members: [],
    }, { uuidIds: true })
    const was = G.__W159D.mem
    const brandOf = async (teamId: string | null) => { const w = brandWorld(teamId); G.__W159D.mem = w; try { return (await drive(() => kit.resolveMeetingKitBrand(joined(w), B1, U_AGENT))).r } finally { G.__W159D.mem = was } }
    const own = await brandOf(TEAM_OWN), other = await brandOf(TEAM_OTHER), solo = await brandOf(null)
    check("T44 POSITIVE (red at base) — driven: the agent's own team is printed beside the brokerage of record, with the cascade's 'License #'", own?.brokerageName === "The Reyes Team · Harbour & Co." && own?.licenseLine === "License #SL0012345 (FL)", own)
    check("T44 NEGATIVE — driven: another tenant's team id on the agent row prints NO team (the cascade's tenant pin holds)", other?.brokerageName === "Harbour & Co." && !JSON.stringify(other ?? {}).includes("Second Realty"), other)
    check("[control] driven: an agent on no team prints the brokerage alone, licence still from the cascade", solo?.brokerageName === "Harbour & Co." && solo?.licenseLine === "License #SL0012345 (FL)", solo)
  }
  // The net sheet's commission line is plain English (seen on the rendered deck and net sheet: "not_on_file" under every row).
  const pd = await tryLoad("lib/documents/presentation-deck.ts")
  if (!fn(pd, "commissionBasisOf")) check("T44 — the deck's commission label reader exists", false)
  else {
    const KEY = /^[a-z]+(?:_[a-z]+)+$/
    const stored = { commissionBasis: "not_on_file" }
    check("[control] the code-token finder sees a stored basis key and is blind to a basis in words", KEY.test(stored.commissionBasis) && !KEY.test("not on file") && !KEY.test("term on file"))
    check("T44 NEGATIVE (red at base) — a stored basis KEY never reaches the page: 'not_on_file' is said 'not on file'", pd.commissionBasisOf(stored) === "not on file", pd.commissionBasisOf(stored))
    check("T44 NEGATIVE — an example rate's key prints the calculator's own label, never the key", pd.commissionBasisOf({ commissionBasis: "scenario_not_agreed", commissionLabel: "5% — an example Dana Reyes entered, not an agreed rate" }) === "5% — an example Dana Reyes entered, not an agreed rate")
    check("T44 POSITIVE — a basis already written in words is printed as given (the rule is not a blanket rewrite)", pd.commissionBasisOf({ commissionBasis: "term on file" }) === "term on file" && pd.commissionBasisOf({}) === null)
  }

  // ═══ OWNER CANARY 44 — the seven-day drip delivers every chapter clip BEFORE the appointment, with receipts ════════════════
  section("CANARY 44 · the seven-day drip: every chapter's clip delivered before the appointment, each with its receipt")
  if (!fn(drip, "materializePresentationSections") || !fn(drip, "deliverDueSections")) check("CANARY 44 — the drip exists", false)
  else {
    const C44 = u("c", 44), E44 = u("d", 44), P44 = u("f", 44)
    T("contacts").push({ id: C44, brokerage_id: B1, email: "seller44@home.test", email_opt_out: false, email_unsubscribed: false, opted_out_at: null, deleted_at: null, dnc_status: false, first_name: "Kim", last_name: "Seller" })
    // The booking carries the seller's zone (America/Chicago): the tenant's send window (follow-up policy, 8–21) is read in it.
    T("calendar_events").push({ id: E44, brokerage_id: B1, status: "scheduled", timezone_name: "America/Chicago", metadata: { lead_time_policy: { mode: "standard", full_programme_available: true } }, entity_type: "contact", entity_id: C44, agent_user_id: U_AGENT, start_at: iso(APPT_H) })
    T("listing_presentations").push({ ...T("listing_presentations").find((p) => p.id === P_RICH)!, id: P44, contact_id: C44, appointment_id: E44, appointment_at: iso(APPT_H), delivery_approved_at: null, status: "ready" })
    T("seller_intakes").push(intake(u("6", 44), B1, C44, RICH_ANSWERS))
    await drive(() => drip.materializePresentationSections(P44, svc()))
    T("listing_presentations").find((p) => p.id === P44)!.delivery_approved_at = iso(-1)
    for (const s of rowsOf(P44)) s.body = { ...s.body, chapter_video: { ai_video_project_id: V_OK, chapter_index: s.section_order, chapter_title: s.title } }
    G.__W159D.sends = []
    // QUIET HOURS, driven: the first part falls due at 2 a.m. where the seller lives. It must NOT go; its row moves to the window.
    const chicagoHour = (ms: number) => Number(new Intl.DateTimeFormat("en-US", { timeZone: "America/Chicago", hour: "numeric", hourCycle: "h23" }).format(new Date(ms))) % 24
    let night = at(1).getTime()
    while (chicagoHour(night) !== 2) night += 3_600_000
    const p0 = rowsOf(P44)[0]
    p0.scheduled_for = new Date(night - 60_000).toISOString()
    const qh = await drive(() => drip.deliverDueSections({ probeFetch: SIMULATED_PLAYBACK, now: new Date(night), decide: deliverAll }, svc()))
    const moved = rowsOf(P44)[0]
    check("CANARY 44 NEGATIVE (red at base) — a part due at 2 a.m. in the seller's zone is NOT sent: its row moves to the moment the tenant's send window opens (8 a.m. there), counted",
      moved.status === "scheduled" && !G.__W159D.sends.some((m: Row) => m.to === "seller44@home.test") && qh.r?.heldQuietHours === 1 && chicagoHour(new Date(moved.scheduled_for).getTime()) === 8 && new Date(moved.scheduled_for).getTime() > night, { r: qh.r ?? qh.threw, at: moved.scheduled_for })
    // One part at a time, each at its own (possibly window-moved) time: after part k is through, exactly k+1 have gone.
    const perTick: number[] = []
    for (let k = 0; k < 7; k++) {
      for (let tries = 0; tries < 3 && rowsOf(P44)[k].status === "scheduled"; tries++) {
        const due = new Date(new Date(rowsOf(P44)[k].scheduled_for).getTime() + 60_000)
        await drive(() => drip.deliverDueSections({ probeFetch: SIMULATED_PLAYBACK, now: due, decide: deliverAll }, svc()))
      }
      perTick.push(rowsOf(P44).filter((x) => x.status === "delivered").length)
    }
    const r44 = rowsOf(P44), appt44 = at(APPT_H).getTime()
    const mails44 = G.__W159D.sends.filter((m: Row) => m.to === "seller44@home.test")
    const sentAt = (s: Row) => new Date(String(s.body?.email_delivery?.attempted_at ?? "")).getTime()
    check("CANARY 44 POSITIVE — all seven chapters delivered, each receipt dated BEFORE the appointment, naming its provider message and a clip the resolver verified playable",
      r44.length === 7 && mails44.length === 7 && r44.every((s) => s.status === "delivered" && sentAt(s) < appt44 && s.body?.email_delivery?.ok === true && !!s.body.email_delivery.message_id && s.body.email_delivery.video?.verified_playable === true && String(s.body.email_delivery.video?.url ?? "").includes("meet-dana.mp4")),
      { n: r44.length, mails: mails44.length, st: r44.map((s) => [s.section_key, s.status, s.body?.email_delivery?.attempted_at, s.body?.email_delivery?.video?.verified_playable]) })
    check("CANARY 44 POSITIVE (red at base) — every receipt records the send window it went in: the seller's zone (from the booking), the tenant's 8–21 hours, and a local hour inside them",
      r44.every((s) => { const w = s.body?.email_delivery?.send_window; return w?.checked === true && w.zone === "America/Chicago" && w.zone_source === "booking" && w.start_hour === 8 && w.end_hour === 21 && w.local_hour >= 8 && w.local_hour < 21 && chicagoHour(sentAt(s)) === w.local_hour }), r44.map((s) => s.body?.email_delivery?.send_window))
    const times44 = r44.map(sentAt)
    check("CANARY 44 — never a burst: one part at a time (1,2,…,7 sent), the seven receipts at least 12 hours apart, in order", perTick.join(",") === "1,2,3,4,5,6,7" && times44.every((t, i) => i === 0 || t - times44[i - 1] >= 12 * 3_600_000 - 120_000), { perTick, at: r44.map((s) => s.body?.email_delivery?.attempted_at) })
    const noZone = rowsOf(P_RICH)[0]?.body?.email_delivery?.send_window
    check("[control] a seller with no zone on file is NOT given a guessed window — the receipt says the window was not read, and why", noZone?.checked === false && /time zone is not on file/.test(String(noZone?.reason)), noZone)
    check("CANARY 44 NEGATIVE — a QUEUED clip never claims a playable receipt (T38, the same resolver) — the receipt above is earned", T("ai_video_projects").find((v) => v.id === V_QUEUED)?.status === "generating" && rowsOf(P_Q)[0].body?.email_delivery?.video?.verified_playable !== true)
  }

  // ═══ OWNER CANARY 45 — a reschedule re-arbitrates; a clip naming the old day never rides ═════════════════════════════════════
  section("CANARY 45 · a reschedule re-plans every unsent part — a chapter clip that names the OLD day is held back; the rest ride")
  if (!fn(drip, "replanOutstandingSections")) check("CANARY 45 — the re-planner exists", false)
  else {
    const C45 = u("c", 45), E45 = u("d", 45), P45 = u("f", 45), V_DATED = u("9", 45)
    const oldDay = new Intl.DateTimeFormat("en-US", { timeZone: "America/Chicago", month: "long", day: "numeric" }).format(at(APPT_H))
    T("contacts").push({ id: C45, brokerage_id: B1, email: "seller45@home.test", email_opt_out: false, email_unsubscribed: false, opted_out_at: null, deleted_at: null, dnc_status: false, first_name: "Lee", last_name: "Seller" })
    T("calendar_events").push({ id: E45, brokerage_id: B1, status: "scheduled", timezone_name: "America/Chicago", metadata: { lead_time_policy: { mode: "standard", full_programme_available: true } }, entity_type: "contact", entity_id: C45, agent_user_id: U_AGENT, start_at: iso(APPT_H) })
    T("listing_presentations").push({ ...T("listing_presentations").find((p) => p.id === P_RICH)!, id: P45, contact_id: C45, appointment_id: E45, appointment_at: iso(APPT_H), delivery_approved_at: null, status: "ready" })
    T("seller_intakes").push(intake(u("6", 45), B1, C45, RICH_ANSWERS))
    T("ai_video_projects").push({ ...T("ai_video_projects").find((v) => v.id === V_OK)!, id: V_DATED, video_url: "https://bucket.test/dated-clip.mp4", script_content: `Hi, I'm Dana Reyes. I will see you on ${oldDay} at your kitchen table.` })
    await drive(() => drip.materializePresentationSections(P45, svc()))
    T("listing_presentations").find((p) => p.id === P45)!.delivery_approved_at = iso(-1)
    const p45 = rowsOf(P45)
    p45[1].body = { ...p45[1].body, chapter_video: { ai_video_project_id: V_DATED, chapter_index: 1, chapter_title: p45[1].title } }
    p45[2].body = { ...p45[2].body, chapter_video: { ai_video_project_id: V_OK, chapter_index: 2, chapter_title: p45[2].title } }
    // Each part goes at its own time — and, the booking carrying the seller's zone, inside the send window (a tick at night moves it).
    const sendPart = async (k: number) => {
      let last = new Date(0)
      for (let tries = 0; tries < 3 && rowsOf(P45)[k].status === "scheduled"; tries++) {
        last = new Date(new Date(rowsOf(P45)[k].scheduled_for).getTime() + 60_000)
        await drive(() => drip.deliverDueSections({ probeFetch: SIMULATED_PLAYBACK, now: last, decide: deliverAll }, svc()))
      }
      return last
    }
    G.__W159D.sends = []
    const due0 = await sendPart(0)
    const sent0 = rowsOf(P45)[0]
    const NEW45 = iso(APPT_H + 96)
    const rp45 = await drive(() => drip.replanOutstandingSections(P45, NEW45, svc(), { now: due0 }))
    const a45 = rowsOf(P45)
    check("CANARY 45 NEGATIVE (red at base) — the clip that says the OLD day is unlinked from its unsent part (kept on the row, said), and the agent is told",
      rp45.r?.ok === true && rp45.r?.staleClips === 1 && !a45[1].body?.chapter_video && a45[1].body?.chapter_video_superseded?.ai_video_project_id === V_DATED && /earlier appointment day/.test(String(a45[1].body?.chapter_video_superseded?.reason)) && T("notifications").some((x) => x.entity_id === P45 && /old appointment day/.test(String(x.title))),
      { r: rp45.r ?? rp45.threw, b1: a45[1].body?.chapter_video, s1: a45[1].body?.chapter_video_superseded })
    check("CANARY 45 POSITIVE — re-arbitrated, not blanket: a clip that names no day keeps riding; the sent part keeps its receipt; every unsent part lands before the NEW meeting's buffer",
      a45[2].body?.chapter_video?.ai_video_project_id === V_OK && a45[0].status === "delivered" && a45[0].delivered_at === sent0.delivered_at && a45.slice(1).every((s) => s.status !== "scheduled" || new Date(s.scheduled_for).getTime() <= at(APPT_H + 96 - 12).getTime()) && rp45.r?.replanned === 6,
      { replanned: rp45.r?.replanned, st: a45.map((s) => [s.section_key, s.status, s.scheduled_for]) })
    G.__W159D.sends = []
    await sendPart(1)
    const m45 = G.__W159D.sends.filter((m: Row) => m.to === "seller45@home.test")
    check("CANARY 45 NEGATIVE (red at base) — on the next tick the part goes out WITHOUT the stale clip (no old-day words, no old clip link)", m45.length >= 1 && !m45.some((m: Row) => String(m.html).includes("dated-clip.mp4") || String(m.html).includes(oldDay)), { n: m45.length })
    if (fn(drip, "scriptNamesAppointmentDay")) {
      const f = drip.scriptNamesAppointmentDay
      const A = "2031-03-15T23:00:00.000Z", B = "2031-03-19T23:00:00.000Z"
      check("[control] the old-day finder sees 'March 15th', 'Mar. 15', 'the 15th of March', '3/15' and the old weekday — and is blind to 'next week' and to a moved day's own date",
        ["See you March 15th.", "Mar. 15 works.", "on the 15th of March", "Meet 3/15 at 6", "See you Saturday"].every((s) => f(s, A, B, "America/Chicago")) && !f("See you next week.", A, B, "America/Chicago") && !f("See you March 19.", A, B, "America/Chicago"))
    } else check("[control] the old-day finder exists (absent at base)", false)
  }

  // ═══ THE BOX KIT, THE BUYER PACK, THE BOOKING TRIGGER — on the box-kit world ════════════════════════════════════════════════
  const kw = kitWorld()
  G.__W159D.mem = kw
  const bkp = await tryLoad("lib/listing-presentation/box-kit-pieces.ts")
  const apdf = await tryLoad("lib/documents/artifact-pdf.ts")
  const prod = await tryLoad("lib/documents/artifact-producer.ts")
  const chainMod = await tryLoad("lib/workflow-orchestrator/chains/listing-appt-prep.ts")
  const buyerMod = await tryLoad("lib/buyer-consultation/consultation-render.ts")
  const font = fn(apdf, "loadPrintFont") ? await apdf.loadPrintFont(ROOT) : null
  const stored = new Map<string, Uint8Array>()
  const docHost = async (_s: unknown, bucket: string, path: string, bytes: Uint8Array) => { const ref = `docref://${bucket}/${path}`; stored.set(ref, bytes); return ref }
  const docsOf = (kind: string, sourceId: string) => (kw.tables.generated_documents ?? []).filter((r) => r.document_type === kind && r.metadata?.source_id === sourceId)
  const textOf = (input: unknown) => JSON.stringify(input)
  const SIX_FIGURE = /\$\s?\d{3},\d{3}/
  const SNAKE = /\b[a-z]+_[a-z]+(?:_[a-z]+)*\b/
  /** Every string a person reads in a composed piece: layout keys (kind, size, layout), the QR's scan address and the brand's own
   *  fields are machine values, not printed words. */
  const visibleText = (v: unknown, key = ""): string[] => {
    if (["kind", "size", "layout", "scanUrl", "brand", "createdAt", "sideInches"].includes(key)) return []
    if (typeof v === "string") return [v]
    if (Array.isArray(v)) return v.flatMap((x) => visibleText(x))
    if (v && typeof v === "object" && !(v instanceof Date)) return Object.entries(v).flatMap(([k, x]) => visibleText(x, k))
    return []
  }

  // ═══ OC-30 / G159-07 — seven real pieces from THIS seller's facts in the TENANT's brand ═════════════════════════════════════
  section("OC-30 · G159-07 — the seven box-kit pieces: each a real rendered PDF from this seller's facts, in the tenant's brand")
  let bk: any = null
  if (!fn(bkp, "assembleSellerBoxKit")) check("OC-30 — the box-kit assembler exists (lib/listing-presentation/box-kit-pieces.ts; absent at base)", false)
  else {
    const r = await drive(() => bkp.assembleSellerBoxKit({ brokerageId: B1, presentationId: P_K, actorUserId: U_AGENT, actorUserType: "agent", origin: ORIGIN }, { client: kw, now: NOW, font, host: docHost }))
    bk = r.r
    const names = ["Pre-Listing Presentation", "Seller Discovery", "VIP Pre-Listing Experience (the box lid)", "Home Description Brochure", "Prep Your Home to Sell Brochure", "Just Listed Postcard", "Just Listed Sign"]
    check("OC-30 POSITIVE (red at base) — the seven owner-named pieces, each rendered, verified and stored as private client material for THIS appointment",
      bk?.ok === true && bk.pieces.length === 7 && bk.pieces.map((p: Row) => p.label).join("|") === names.join("|") && bk.pieces.every((p: Row) => p.ok && p.state === "rendered_verified" && p.pageCount >= 1 && p.bytes?.length > 1000) && docsOf("seller_box_kit_piece", P_K).length === 7 && docsOf("seller_box_kit_piece", P_K).every((d) => d.metadata?.artifact?.privacy_class === "private_client" && d.metadata?.artifact?.detail?.appointment_id === E_K && !d.metadata?.artifact?.superseded_by && d.metadata?.artifact?.version === 1),
      bk?.ok ? bk.pieces.map((p: Row) => [p.piece, p.state, p.pageCount, p.reason]) : bk ?? r.threw)
    const sizes = bk?.ok ? bk.pieces.map((p: Row) => docsOf("seller_box_kit_piece", P_K).find((d) => d.id === p.documentId)?.metadata?.artifact?.detail?.page_size) : []
    check("OC-30 — each piece in its own printed format (letter presentation and questionnaire, half-letter booklet, tri-fold, 12×9 lid, 6×9 postcard, 24×18 sign)", sizes.join(",") === "letter,letter,box_lid_12x9,half_letter,trifold_letter,postcard_6x9,sign_24x18", sizes)
    const subj = fn(kit, "resolveKitSubject") ? await kit.resolveKitSubject(kw, { brokerageId: B1, presentationId: P_K }) : null
    const facts = subj?.ok ? await quiet(() => kit.loadMeetingKitFacts(kw, { brokerageId: B1, ...subj }, { now: NOW })) : null
    const brandA = { primaryColor: "#1f3a5f", accentColor: "#c8a24a", brokerageName: "Harbour & Co.", agentName: "Dana Reyes", agentPhone: "555-0100", agentEmail: "dana@harbour.test", licenseLine: "License #SL0012345 (FL)", showEhoMark: true }
    const brandB = { primaryColor: "#2e5e4e", accentColor: "#d9822b", brokerageName: "Meadow Lane Realty", agentName: "Priya Nair", agentPhone: "555-0199", agentEmail: "priya@meadow.test", licenseLine: "License #SL7654321 (FL)", showEhoMark: true }
    const qrAll = Object.fromEntries((pp?.BOX_KIT_PIECES ?? []).map((k: string) => [k, { scanUrl: `${ORIGIN}/api/qr/scan?slug=fixture${k.length}`, sideInches: 2 }]))
    if (facts?.ok && fn(bkp, "sellerBoxKitPieceInputs")) {
      const withheld = bkp.sellerBoxKitPieceInputs(facts.facts, { brand: brandA, qr: qrAll, pricing: "withheld", createdAt: NOW })
      const authorized = bkp.sellerBoxKitPieceInputs(facts.facts, { brand: brandA, qr: qrAll, pricing: "authorized", createdAt: NOW })
      const asB = bkp.sellerBoxKitPieceInputs(facts.facts, { brand: brandB, qr: qrAll, pricing: "withheld", createdAt: NOW })
      const wText = textOf(withheld.map((b: Row) => b.input)), aText = textOf(authorized.map((b: Row) => b.input)), bText = textOf(asB.map((b: Row) => b.input))
      check("[control] the six-figure finder sees the authorized proceeds on the presentation (the composition can carry a price when allowed)", SIX_FIGURE.test(aText) && mentionsFigure(aText, /\$\s?\d{3},\d{3}/))
      // The seller's own figures: the CMA range (= the net sheet's list prices), each comparable's sale and adjusted price.
      const sellerFigures = [410000, 432500, 455000, ...[1, 2, 3].flatMap((n) => [420000 + n * 9000, 424000 + n * 9000])]
      const figRe = (n: number) => new RegExp(`\\b${String(n).slice(0, -3)},?${String(n).slice(-3)}\\b`)
      const finPage = (withheld[0]?.input?.pages ?? []).find((pg: Row) => pg.eyebrow === "Financial")
      // "How it is figured" and "Source" — the 159C producer's own rate and citation text (e.g. a statute's rate tier).
      const formulaText = JSON.stringify((finPage?.blocks ?? []).filter((b: Row) => b.kind === "table").flatMap((b: Row) => b.rows.map((r: string[]) => [r[2], r[3]])))
      const printedSix = wText.match(/\$\s?\d{3},\d{3}/g) ?? []
      check("[control] the seller-figure finder sees the seller's list prices in the AUTHORIZED composition (the same composer, pricing shared) and in prose", sellerFigures.slice(0, 3).every((n) => mentionsFigure(aText, figRe(n))) && mentionsFigure("Market-aligned — list price $432,500", figRe(432500)), sellerFigures.slice(0, 3).filter((n) => !mentionsFigure(aText, figRe(n))))
      check("G159-07 NEGATIVE (red at base) — advance material states NO price: none of the seller's figures (CMA range, list prices, comparable sale or adjusted prices) anywhere in the seven pieces; the only dollar amounts are the closing-cost formulas' own rate tiers",
        sellerFigures.every((n) => !mentionsFigure(wText, figRe(n))) && printedSix.every((m) => formulaText.includes(m)) && /Nothing in this box states a price/.test(wText), { printedSix, hits: sellerFigures.filter((n) => mentionsFigure(wText, figRe(n))) })
      check("G159-07 POSITIVE — THIS seller's own words are printed, attributed: the porch, the oak, the dogs, the workshop — and the closing-cost lines from the 159C producer (rows, no amounts)",
        ["the screened back porch", "We planted the oak by the driveway", "showings with our two dogs", "a workshop in the garage"].every((s) => wText.includes(s)) && /told by/.test(wText) && /Closing cost/.test(wText), null)
      const seen = visibleText(withheld.map((b: Row) => b.input))
      check("[control] the snake_case finder sees an internal key in a specimen", SNAKE.test("Your next_home_secured answer"))
      check("G159-07 — every word a person reads is plain English: no snake_case key, no code path in the seven pieces (every printed string walked)", seen.length > 50 && !seen.some((s) => SNAKE.test(s) || /\blib\//.test(s)), seen.filter((s) => SNAKE.test(s) || /\blib\//.test(s)).slice(0, 6))
      check("OC-27 / OC-30 — the TENANT's brand kit, never another's: a second tenant's pieces carry its own name, colour and licence and none of the first's", bText.includes("Meadow Lane Realty") && bText.includes("#2e5e4e") && bText.includes("SL7654321") && !bText.includes("Harbour & Co.") && !bText.includes("#1f3a5f") && !bText.includes("Dana Reyes"))
      const s2 = await kit.resolveKitSubject(kw, { brokerageId: B1, presentationId: P_K2 })
      const f2 = s2?.ok ? await quiet(() => kit.loadMeetingKitFacts(kw, { brokerageId: B1, ...s2 }, { now: NOW })) : null
      const other = f2?.ok ? textOf(bkp.sellerBoxKitPieceInputs(f2.facts, { brand: brandA, qr: qrAll, pricing: "withheld", createdAt: NOW }).map((b: Row) => b.input)) : ""
      check("G159-07 — a different seller gets a different kit: her own words, none of the first seller's", other.includes("bookshelves in the den") && other.includes("corner lot") && !other.includes("screened back porch") && !other.includes("two dogs"))
      // The mailer reaches strangers (inspected render, 2026-12-07): it quotes what the owners love about the HOME, never the
      // household's story — which the seller's own presentation still carries (the control).
      const pieceText = (builds: Row[], piece: string) => textOf(builds.find((b) => b.piece === piece)?.input ?? "")
      // Inspected render (2026-12-07): "What to bring" said only "any questions" while the 159C estimate printed the payoff as not
      // available — the one line only the seller's lender can give is now asked for by name (never estimated).
      check("G159-07 POSITIVE — a real next step from the 159C estimate's own gap: the seller is asked to bring the mortgage statement the payoff line needs",
        /Your latest mortgage statement/.test(pieceText(withheld, "pre_listing_presentation")) && /Mortgage payoff/.test(pieceText(withheld, "pre_listing_presentation")))
      // Inspected render (2026-12-07): the tri-fold's checklist cut each step mid-sentence ("…answers at your meeting on March…").
      const checklistOf = (builds: Row[], piece: string) => ((builds.find((b: Row) => b.piece === piece)?.input?.pages ?? []) as Row[]).flatMap((pg) => (pg.blocks ?? []).filter((x: Row) => x.kind === "checklist").flatMap((x: Row) => x.items as string[]))
      const ruthBuilds: Row[] = f2?.ok ? bkp.sellerBoxKitPieceInputs(f2.facts, { brand: brandB, qr: qrAll, pricing: "withheld", createdAt: NOW }) : []
      const stepPairs = [withheld, ruthBuilds].map((bs) => ({ tri: checklistOf(bs, "prep_your_home_brochure"), pres: checklistOf(bs, "pre_listing_presentation") }))
      check("[control] the cut-step finder sees a step cut mid-sentence", /…$/.test("it is the first thing Dana answers at your meeting on March…"))
      check("G159-07 — the tri-fold prints each prep step WHOLE, for both sellers: the same steps as the presentation, none cut mid-sentence",
        stepPairs.every((sp) => sp.tri.length >= 3 && sp.tri.every((t) => !/…$/.test(t) && sp.pres.includes(t))), stepPairs.map((sp) => sp.tri.filter((t) => /…$/.test(t) || !sp.pres.includes(t))))
      check("[control] the household's story IS in the seller's own presentation (the finder below can see it)", pieceText(withheld, "pre_listing_presentation").includes("We planted the oak by the driveway"))
      check("G159-07 / fair housing NEGATIVE — the Just Listed postcard quotes the home's strength, never the household's story (for either seller)",
        pieceText(withheld, "just_listed_postcard").includes("the screened back porch") && !pieceText(withheld, "just_listed_postcard").includes("We planted the oak") && !/bookshelves|late husband/.test(f2?.ok ? pieceText(bkp.sellerBoxKitPieceInputs(f2.facts, { brand: brandA, qr: qrAll, pricing: "withheld", createdAt: NOW }), "just_listed_postcard") : "bookshelves"),
        pieceText(withheld, "just_listed_postcard").slice(0, 400))
      // Inspected render (2026-12-07): the presentation's closing-cost table cut its cells with an ellipsis — who pays a cost and
      // where its figure came from were unreadable. Judged on the STORED BYTES of the assembled presentation: every word of every
      // 159C row is extractable, and the table's page has no cut.
      const signIn = withheld.find((b: Row) => b.piece === "just_listed_sign")?.input
      const ctl = bk?.ok && signIn && fn(apdf, "renderPrintPiecePdf") ? await drive(() => apdf.renderPrintPiecePdf({ ...signIn, pages: [{ ...signIn.pages[0], heading: "Coming soon to Example Oak Street…" }] }, { font })) : null
      // The renderer prints "…" as "..." when the face lacks the glyph (printableText) — measured by this control on the first run,
      // which caught a finder that looked only for "…" and would have read a cut table as whole. A cut is either spelling.
      const CUT = /…|\.\.\./
      const ctlText = ctl?.r?.bytes ? (await pdfPageTexts(ctl.r.bytes)).join("\n") : ""
      check("[control] the PDF text reader sees an ellipsis the print renderer drew (a cut is extractable, so its absence below is measured)", /Example Oak Street(…|\.\.\.)/.test(ctlText) && CUT.test(ctlText), ctlText.slice(0, 200) || ctl?.threw)
      const presBytes = bk?.ok ? (bk.pieces as Row[]).find((p) => p.piece === "pre_listing_presentation")?.bytes : null
      const presPages = presBytes ? await pdfPageTexts(presBytes) : []
      const cellRows: string[][] = (finPage?.blocks ?? []).filter((b: Row) => b.kind === "table").flatMap((b: Row) => b.rows as string[][])
      const words = [...new Set(cellRows.flat().flatMap((c) => String(c ?? "").split(/[^A-Za-z]+/)).filter((w) => w.length >= 4))]
      const flatPres = presPages.join(" ").replace(/\s+/g, " ")
      const finPages = presPages.filter((t) => cellRows.some((r) => t.includes(String(r[0] ?? "").slice(0, 12))))
      const missing = words.filter((w) => !flatPres.includes(w))
      check("G159-07 — the closing-cost table prints every cell WHOLE on the stored presentation: each word of each 159C row (label, who pays, how it is figured, source) is on the page, and the table's page carries no cut",
        cellRows.length >= 3 && words.length >= 10 && finPages.length >= 1 && missing.length === 0 && !finPages.some((t) => CUT.test(t)), { rows: cellRows.length, missing: missing.slice(0, 8), cut: finPages.flatMap((t) => t.split("\n").filter((l) => CUT.test(l))).slice(0, 4) })
    } else check("G159-07 — the composer and the kit facts are loadable", false, facts)
    const ban = /kling|axen/i
    check("[control] the subscriber-name finder sees the reference brand in a specimen", ban.test("The Kling Group | AXEN Realty"))
    check("OC-27 / §5 NEGATIVE — no reference subscriber's brand or words in the renderer or the pieces (stripped source)", !ban.test(src("lib/listing-presentation/box-kit-pieces.ts")) && !ban.test(src("lib/documents/artifact-pdf.ts")) && !ban.test(src("lib/buyer-consultation/consultation-render.ts")))
    if (bk?.ok) {
      const task = (kw.tables.tasks ?? []).find((t) => (t.tags ?? []).includes(`box_kit_evidence:${P_K}`))
      check("G159-07 NEGATIVE — a seller fact nobody gave us is a BLANK to confirm together plus ONE evidence task for the agent — never made up",
        bk.blanks.length > 0 && !!task && bk.blanks.every((b: string) => String(task.description).includes(b)) && bk.evidence?.action === "created", { blanks: bk.blanks, task: task?.description, ev: bk.evidence })
      // Inspected render (2026-12-07): the task asked for the bedrooms three ways ("the number of bedrooms", "bedrooms and
      // bathrooms", "the home's bedrooms, bathrooms and living area"). One missing fact is ONE line of the agent's task.
      const bedLines = (bk.blanks as string[]).filter((b) => /bedroom/i.test(b))
      check("G159-07 — one missing fact is asked for ONCE: the agent's evidence task names the bedrooms in exactly one line", bedLines.length === 1, bk.blanks)
    }
  }

  // ═══ G159-10 / OWNER CANARY 46 — one versioned packet; the QR DECODED from every PDF ═══════════════════════════════════════
  section("CANARY 46 · G159-10 — the box QR, decoded from each PDF, opens the SAME versioned authorized digital packet")
  {
    const ref = "https://other.test/api/qr/scan?slug=Zx81Pq0042777", mixed = "HTTPS://A.TEST/12345678901234567890/X?S=abc"
    check("[control] the PDF QR decoder decodes reference encodings it was not told (byte, numeric and alphanumeric segments) and refuses noise",
      decodeQrMatrix(referenceMatrix(ref)) === ref && decodeQrMatrix(referenceMatrix(mixed)) === mixed && decodeQrMatrix(referenceMatrix("https://app.test/x")) === "https://app.test/x" && decodeQrMatrix(Array.from({ length: 25 }, () => Array(25).fill(false))) === null)
  }
  if (!bk?.ok) check("CANARY 46 — the kit rendered (absent at base)", false)
  else {
    const v = String(bk.kitVersion)
    const base = fn(pp, "sellerDigitalPacketUrl") ? pp.sellerDigitalPacketUrl(ORIGIN, P_K) : "__none__"
    const codes = (kw.tables.qr_codes ?? []).filter((q) => String(q.label ?? "").startsWith(`artifact:listing_presentations:${P_K}:mail_panel:`))
    const decoded: Array<{ piece: string; scan: string; got: string[]; uris: string[]; target: string | null }> = []
    for (const p of bk.pieces as Row[]) {
      const q = await pdfQrCodes(p.bytes)
      const qrRow = codes.find((c) => c.id === p.qrCodeId)
      decoded.push({ piece: p.piece, scan: p.scanUrl, got: q.matrices.map((m) => decodeQrMatrix(m) ?? "<undecodable>"), uris: q.uris, target: qrRow?.target_url ?? null })
    }
    check("CANARY 46 POSITIVE (red at base) — every piece's printed QR DECODES (from the PDF's own vector modules) to its tracked code, and its link annotation is the same address",
      decoded.length === 7 && decoded.every((d) => d.got.length >= 1 && d.got.every((g) => g === d.scan) && d.uris.includes(d.scan)), decoded.map((d) => [d.piece, d.got, d.scan]))
    check("CANARY 46 POSITIVE (red at base) — all seven codes resolve to ONE address: the seller's digital packet at THIS kit version (the email's plan page + ?v=)",
      codes.length === 7 && decoded.every((d) => d.target === bk.packetUrl) && bk.packetUrl === `${base}?v=${v}` && /^[0-9a-f]{16}$/.test(v), { packet: bk.packetUrl, targets: decoded.map((d) => d.target) })
    check("G159-10 — tracked scan attribution without inventing identity: one code per piece (seven distinct), minted by the ONE minter for this seller's appointment, naming no lead",
      new Set(codes.map((c) => c.slug)).size === 7 && codes.every((c) => String(c.mint_context?.variant).startsWith("box_kit:") && String(c.mint_context?.variant).endsWith(`:${E_K}`) && c.mint_context?.contact_id === C_K && !c.mint_context?.lead_id) && (kw.tables.qr_scans ?? []).length === 0,
      codes.map((c) => c.mint_context?.variant))
    check("G159-10 — the box kit mints through the ONE QR authority (resolveArtifactQrSlot) — no second minter (stripped source)", /resolveArtifactQrSlot\(/.test(code("lib/listing-presentation/box-kit-pieces.ts")) && !/QRCode\.create|toDataURL\(/.test(code("lib/listing-presentation/box-kit-pieces.ts")))

    // PAID PRINT — provider + budget + grant; a label is not a delivery.
    const policyOn = { ...pp.resolvePresellPolicy({}).policy, boxKit: pp.resolveBoxKitPolicy({ enabled: true, max_usd_per_kit: 60, provider_contract_ref: "contract-1" }) }
    const orders: Row[] = []
    const provider = { key: "fixture_box_provider", contracted: true, quoteUsd: 42, ship: async (o: Row) => { orders.push(o); return { ok: true as const, orderId: `box-ord-${orders.length}`, carrierReceipt: null, tracking: null, chargedUsd: 41.5 } } }
    const ctxK = { brokerageId: B1, contactId: C_K, agentUserId: U_AGENT, metadata: { appointment_id: E_K } }
    const g0 = fn(bkp, "sellerBoxKitPrintGrant") ? await bkp.sellerBoxKitPrintGrant(kw, { brokerageId: B1, presentationId: P_K, kitVersion: v }) : null
    const before = fn(chainMod, "planBoxKitForChain") ? await drive(() => chainMod.planBoxKitForChain(kw, ctxK, policyOn, true, K_APPT, { provider, now: NOW, packet: { presentationId: P_K, origin: ORIGIN }, boxKitDeps: { font, host: docHost } })) : { r: null, threw: "absent" }
    check("G159-10 NEGATIVE (red at base) — paid print NEVER starts without a person's approval of the pieces: rendered-only pieces → no order, the reason said to the agent",
      g0?.approved === false && g0.pending.length === 7 && before.r?.mode === "digital" && before.r.reasons.includes("box_kit_print_not_approved") && orders.length === 0 && (kw.tables.notifications ?? []).some((x) => x.type === "prelisting_box_kit_digital" && /approved by a person/.test(String(x.body))),
      { g0, r: before.r ? { mode: before.r.mode, reasons: before.r.reasons } : before.threw, orders: orders.length })
    check("OC-30 — re-running the booking chain over unchanged facts re-renders the same bytes and REUSES each piece's row (seven rows, none superseded — piece two never supersedes piece one)",
      docsOf("seller_box_kit_piece", P_K).length === 7 && docsOf("seller_box_kit_piece", P_K).every((d) => !d.metadata?.artifact?.superseded_by) && new Set(docsOf("seller_box_kit_piece", P_K).map((d) => d.metadata?.artifact?.version_key)).size === 7,
      docsOf("seller_box_kit_piece", P_K).map((d) => [d.metadata?.artifact?.version_key, d.metadata?.artifact?.version, d.metadata?.artifact?.superseded_by]))
    const approvals: Row[] = []
    for (const p of bk.pieces as Row[]) {
      const doc = (kw.tables.generated_documents ?? []).find((d) => d.id === p.documentId)
      approvals.push((await drive(() => prod.approveArtifact({ brokerageId: B1, documentId: p.documentId, approverUserId: U_AGENT, approverUserType: "agent", expectSha256: doc?.metadata?.artifact?.sha256 }, { client: kw, now: NOW }))).r)
    }
    const g1 = await bkp.sellerBoxKitPrintGrant(kw, { brokerageId: B1, presentationId: P_K, kitVersion: v })
    const after = await drive(() => chainMod.planBoxKitForChain(kw, ctxK, policyOn, true, K_APPT, { provider, now: NOW, packet: { presentationId: P_K, origin: ORIGIN }, boxKitDeps: { font, host: docHost } }))
    check("G159-10 POSITIVE — once the agent approved all seven, provider + budget + grant → ONE order, its QR destination the same versioned packet, the seven approved PDFs named",
      g1.approved === true && after.r?.mode === "ship" && orders.length === 1 && orders[0].qrDestination === bk.packetUrl && (orders[0].documents ?? []).length === 7 && (orders[0].documents as Row[]).every((d) => bk.pieces.some((p: Row) => p.documentId === d.documentId)),
      { g1, mode: after.r?.mode, reasons: after.r?.reasons, order: orders[0] })
    const noBudget = pp.decideBoxKit({ policy: { ...policyOn, boxKit: { ...policyOn.boxKit, maxUsdPerKit: null } }, verifiedAddress: true, appointmentAt: K_APPT, now: NOW, costUsd: 42, provider, qrDestination: bk.packetUrl, printGrant: g1 })
    const noProvider = pp.decideBoxKit({ policy: policyOn, verifiedAddress: true, appointmentAt: K_APPT, now: NOW, costUsd: 42, provider: { key: null, contracted: false }, qrDestination: bk.packetUrl, printGrant: g1 })
    check("G159-10 NEGATIVE — with the grant but no budget, or no contracted provider, nothing ships (each reason named)", noBudget.mode === "digital" && noBudget.reasons.includes("box_kit_no_budget") && noProvider.mode === "digital" && noProvider.reasons.includes("box_kit_provider_not_contracted"))
    const label = pp.boxKitDeliveryClaim({ orderId: "box-ord-1", carrierReceipt: "LABEL-1Z999", deliveryScanAt: null })
    const scan = pp.boxKitDeliveryClaim({ orderId: "box-ord-1", carrierReceipt: "LABEL-1Z999", deliveryScanAt: iso(48) })
    check("G159-10 NEGATIVE — a shipping label is not a delivery (shipped, delivery not confirmed); only the carrier's delivery scan says delivered", label.state === "shipped" && !/^Delivered/.test(label.text) && after.r?.claim?.state !== "delivered" && scan.state === "delivered", { label, claim: after.r?.claim })

    // WHAT AN OLD QR MAY OPEN — the plan door's reader.
    if (!fn(bkp, "readSellerPacketAccess")) check("CANARY 46 — the packet-access reader exists (absent at base)", false)
    else {
      const presK = kw.tables.listing_presentations.find((p) => p.id === P_K)!
      presK.delivery_approved_at = iso(-1)
      const read = (lv: string | null) => bkp.readSellerPacketAccess(kw, { presentationId: P_K, linkVersion: lv })
      const a0 = await read(v)
      // SIMULATED share record: an approved net sheet delivered through the portal to THIS seller for THIS kit version.
      kw.tables.generated_documents.push({ id: K(90), brokerage_id: B1, document_type: "seller_net_sheet", metadata: { source_id: P_K, artifact: { kind: "seller_net_sheet", sha256: "ab".repeat(32), version: 1, detail: { presentation_id: P_K }, deliveries: [{ channel: "portal", recipient: `contact:${C_K}`, receipt: v, sha256: "ab".repeat(32) }] } } })
      const a1 = await read(v)
      check("CANARY 46 POSITIVE — the current versioned link opens the plan; private pricing opens ONLY with the agent's recorded private share for THIS version", a0.open === true && a0.pricing === false && a1.state === "open" && a1.pricing === true && a1.currentVersion === v, { a0, a1 })
      const intakeK = kw.tables.seller_intakes.find((r) => r.contact_id === C_K)!
      const was = intakeK.answers
      intakeK.answers = { ...was, biggest_worry: said("the roof inspection") }
      const stale = await read(v)
      intakeK.answers = was
      presK.appointment_id = E_K2
      const replaced = await read(v)
      presK.appointment_id = E_K
      const evK = kw.tables.calendar_events.find((e) => e.id === E_K)!
      evK.status = "cancelled"
      const cancelled = await read(v)
      evK.status = "confirmed"
      const ctK = kw.tables.contacts.find((c) => c.id === C_K)!
      ctK.deleted_at = iso(-1)
      const revoked = await read(v)
      ctK.deleted_at = null
      const forged = await read("0123456789abcdef")
      const restored = await read(v)
      check("CANARY 46 NEGATIVE (red at base) — an OLD QR never opens private pricing: a corrected answer (stale version) or a replaced appointment opens the current plan WITHOUT pricing",
        stale.state === "open_stale_version" && stale.pricing === false && replaced.state === "open_replaced_appointment" && replaced.pricing === false, { stale, replaced })
      check("CANARY 46 NEGATIVE (red at base) — a cancelled appointment, a revoked recipient or a version never printed opens NOTHING",
        cancelled.open === false && cancelled.state === "closed_cancelled" && revoked.open === false && revoked.state === "closed_recipient_revoked" && forged.open === false && forged.state === "closed_unknown_version", { cancelled, revoked, forged })
      check("[control] restored, the same link opens pricing again (the negatives above were the change, not a broken reader)", restored.pricing === true, restored)
    }
  }

  // ═══ G159-09 / OWNER CANARY 43 — the buyer's own printable pack; zero seller material; no seller prep ═══════════════════════
  section("CANARY 43 · G159-09 — the buyer consultation: its own branded printable pack, ZERO seller reels or net-sheet material, no seller prep")
  if (!fn(buyerMod, "produceBuyerConsultationPack")) check("G159-09 — the buyer pack producer exists (absent at base)", false)
  else {
    const reels0 = G.__W159D.reelCalls.length, sends0 = G.__W159D.sends.length, ev0 = (G.__W159D.events ?? []).length
    const b1 = await drive(() => buyerMod.produceBuyerConsultationPack({ brokerageId: B1, presentationId: P_KB, actorUserId: U_AGENT, actorUserType: "agent", asManager: "shopping_agent" }, { client: kw, now: NOW, font, host: docHost }))
    const b2 = await drive(() => buyerMod.produceBuyerConsultationPack({ brokerageId: B1, presentationId: P_KB2, actorUserId: U_AGENT, actorUserType: "agent", asManager: "shopping_agent" }, { client: kw, now: NOW, font, host: docHost }))
    const d1 = docsOf("buyer_consultation_pack", P_KB)[0]
    check("G159-09 POSITIVE (red at base) — each buyer gets a rendered, verified, branded pack prepared by the Shopping manager (accountable), stored as private client material",
      b1.r?.ok === true && b2.r?.ok === true && b1.r.pageCount >= 9 && b1.r.state === "rendered_verified" && d1?.metadata?.artifact?.prepared_by === "manager:shopping_agent" && d1?.metadata?.artifact?.privacy_class === "private_client" && (kw.tables.agent_action_ledger ?? []).some((l) => l.actor_manager_key === "shopping_agent" || l.actor?.managerKey === "shopping_agent" || JSON.stringify(l).includes("shopping_agent")),
      { b1: b1.r ?? b1.threw, b2: b2.r ? { ok: b2.r.ok, error: b2.r.error } : b2.threw })
    const lf1 = await buyerMod.loadBuyerConsultationFacts(kw, { brokerageId: B1, presentationId: P_KB })
    const lf2 = await buyerMod.loadBuyerConsultationFacts(kw, { brokerageId: B1, presentationId: P_KB2 })
    const brand = { primaryColor: "#1f3a5f", brokerageName: "Harbour & Co.", agentName: "Dana Reyes", licenseLine: "License #SL0012345 (FL)", showEhoMark: true }
    const i1 = lf1.ok ? buyerMod.buyerConsultationPackInput(lf1.facts, brand, { createdAt: NOW }) : null
    const i2 = lf2.ok ? buyerMod.buyerConsultationPackInput(lf2.facts, brand, { createdAt: NOW }) : null
    const t1 = textOf(i1?.input ?? ""), t2 = textOf(i2?.input ?? "")
    const SECTIONS = ["Objectives", "Readiness", "Your search", "Market context", "Tours", "Representation", "Offers", "Inspections", "Next steps"]
    check("G159-09 POSITIVE — substantive: objectives, readiness and financing (loan types), criteria and saved homes, tours, market context, the agreement and how the agent is paid, offers, inspections, next steps",
      SECTIONS.every((s) => (i1?.input.pages ?? []).some((p: Row) => p.eyebrow === s)) && /FHA loan/.test(t1) && /\$420,000/.test(t1) && /2\.5% of the purchase price/.test(t1) && /Exclusive buyer agreement/.test(t1) && /\$389,000/.test(t1) && !/\$999,000/.test(t1), null)
    // Inspected render (2026-12-07): the offer page printed "shaped by your fha loan" — an acronym lower-cased mid-sentence.
    check("[control] the lower-cased-acronym finder sees 'your fha loan' in a specimen", /\b(fha|va|usda)\b/.test("shaped by your fha loan"))
    check("G159-09 — a loan type keeps its capitals mid-sentence ('your FHA loan'), never a lower-cased key", /your FHA loan/.test(t1) && !/\b(fha|va|usda)\b/.test(t1), t1.match(/shaped by[^"]{0,40}/)?.[0])
    const NET = /net sheet|net to you|your proceeds|seller proceeds|comparative market analysis|\bCMA\b|closing-cost estimate|list your home/i
    check("[control] the seller-material finder sees net-sheet words in a seller specimen", NET.test("Estimated seller proceeds at the target price") && NET.test("Your CMA"))
    check("CANARY 43 NEGATIVE (red at base) — ZERO seller material in the buyer's pack: no net-sheet words, none of the seller's numbers (figure finder), no seller reel queued, nothing sent",
      !!i1 && !NET.test(t1) && !NET.test(t2) && !mentionsFigure(t1 + t2, /432,?500/) && !mentionsFigure(t1 + t2, /410,?000/) && !mentionsFigure(t1 + t2, /455,?000/) && G.__W159D.reelCalls.length === reels0 && G.__W159D.sends.length === sends0, t1.match(NET))
    const lines = (t: Row | null) => new Set(((t?.input.pages ?? []) as Row[]).flatMap((p) => p.blocks.flatMap((b: Row) => (b.items ?? b.rows ?? []).map((x: unknown) => JSON.stringify(x)))))
    const L1 = lines(i1), L2 = lines(i2)
    const shared = [...L1].filter((x) => L2.has(x)).length
    check("G159-09 — two different buyers produce meaningfully different packs (their own city, money, agreement and homes; under half the lines shared)",
      shared / Math.max(1, Math.min(L1.size, L2.size)) < 0.5 && /Milton/.test(t2) && /proof-of-funds/.test(t2) && !/Milton/.test(t1) && !/Pace/.test(t2) && /buyer agreement/.test(t2), { shared, n1: L1.size, n2: L2.size })
    const sellerAsBuyer = await drive(() => buyerMod.produceBuyerConsultationPack({ brokerageId: B1, presentationId: P_K, actorUserId: U_AGENT, actorUserType: "agent", asManager: "shopping_agent" }, { client: kw, now: NOW, font, host: docHost }))
    const buyerAsSeller = fn(bkp, "assembleSellerBoxKit") ? await drive(() => bkp.assembleSellerBoxKit({ brokerageId: B1, presentationId: P_KB, actorUserId: U_AGENT, actorUserType: "agent", origin: ORIGIN }, { client: kw, now: NOW, font, host: docHost })) : { r: null }
    check("G159-09 NEGATIVE — cross-contamination refused both ways: a seller's plan gets no buyer pack, a buyer consultation gets no seller box kit (nothing stored)",
      sellerAsBuyer.r?.ok === false && /seller/.test(String(sellerAsBuyer.r?.error)) && buyerAsSeller.r?.ok === false && docsOf("seller_box_kit_piece", P_KB).length === 0 && docsOf("buyer_consultation_pack", P_K).length === 0, { a: sellerAsBuyer.r, b: buyerAsSeller.r })
    if (!fn(chainMod, "fireListingAppointmentSetForBooking")) check("G159-09 — the booking trigger is loadable", false)
    else {
      const fire = (id: string) => drive(() => chainMod.fireListingAppointmentSetForBooking(kw, { calendarEventId: id, origin: "agent_calendar" }))
      const evBefore = (G.__W159D.events ?? []).length
      const bc = await fire(E_KB), bx = await fire(E_KX)
      const evMid = (G.__W159D.events ?? []).length
      const sel = await fire(E_K)
      const evAfter = (G.__W159D.events ?? []).filter((e: Row) => e.event_type === "listing.appointment_set")
      check("G159-09 NEGATIVE — a buyer consultation booking CANNOT start the seller's prep: no listing.appointment_set, no seller intake (the event type and the buyer contact both refuse)",
        bc.r?.status === "refused" && /not_a_listing_appointment/.test(String(bc.r?.reason)) && bx.r?.status === "refused" && /not_a_seller:buyer/.test(String(bx.r?.reason)) && evMid === evBefore && evBefore === ev0 && !(kw.tables.seller_intakes ?? []).some((s) => s.contact_id === C_KB), { bc: bc.r, bx: bx.r })
      check("[control] the same trigger on the SELLER's listing appointment records ONE listing.appointment_set (the counter sees an event)", ["started", "deduped", "error"].includes(String(sel.r?.status)) && evAfter.length === 1 && evAfter[0].entity_id === E_K, { sel: sel.r, events: evAfter.length })
    }
  }

  // ═══ R2E-08 — the two paid seller-pricing doors act only on THIS tenant's listing, for a staff seat with reach ═════════════
  section("R2E-08 · the seller-pricing doors (price prediction, AI comp scoring) — session tenant, staff seat, the one listing reach rule, before any read or spend")
  {
    const TA = u("b", 81), TB = u("b", 82)
    const U_OWN = u("a", 81), U_PEER = u("a", 82), U_VEND = u("a", 83), U_PORTAL = u("a", 84), U_BOWNER = u("a", 85), U_COMP = u("a", 86)
    const AG_OWN = u("e", 81), AG_PEER = u("e", 82), AG_B = u("e", 83)
    const L_A = u("7", 81), L_A2 = u("7", 82), CMA_RA = u("3", 81), CMA_RA2 = u("3", 82), CT_A = u("c", 83)
    // R2E-15a: U_PORTAL is L_A's OWN seller (contact CT_A); U_BUYERC is a contact seat of the same tenant who is not.
    const U_BUYERC = u("a", 87), CT_B = u("c", 85), AGR_A = u("9", 81), NS_A = u("8", 81)
    const ago = (h: number) => new Date(NOW.getTime() - h * 3_600_000).toISOString()
    const rw = memSupabase({
      users: [
        { id: U_OWN, brokerage_id: TA, user_type: "agent", platform_role: null, team_id: null, location_id: null },
        { id: U_PEER, brokerage_id: TA, user_type: "agent", platform_role: null, team_id: null, location_id: null },
        { id: U_VEND, brokerage_id: TA, user_type: "vendor", platform_role: null, team_id: null, location_id: null },
        { id: U_PORTAL, brokerage_id: TA, user_type: "contact", platform_role: null, team_id: null, location_id: null },
        { id: U_BUYERC, brokerage_id: TA, user_type: "contact", platform_role: null, team_id: null, location_id: null },
        { id: U_COMP, brokerage_id: TA, user_type: "compliance_officer", platform_role: null, team_id: null, location_id: null },
        { id: U_BOWNER, brokerage_id: TB, user_type: "broker_owner", platform_role: null, team_id: null, location_id: null },
      ],
      agents: [
        { id: AG_OWN, user_id: U_OWN, brokerage_id: TA, team_id: null },
        { id: AG_PEER, user_id: U_PEER, brokerage_id: TA, team_id: null },
        { id: AG_B, user_id: U_BOWNER, brokerage_id: TB, team_id: null },
        // A former agent now seated as a VENDOR, and one now seated as a CONTACT — each keeps their agents row. The old net-sheet
        // door refused a vendor only when it had no agents row (by accident); these two prove the SEAT is what is asked now.
        { id: u("e", 84), user_id: U_VEND, brokerage_id: TA, team_id: null },
        { id: u("e", 85), user_id: U_BUYERC, brokerage_id: TA, team_id: null },
      ],
      listings: [
        { id: L_A, brokerage_id: TA, agent_id: AG_OWN, seller_contact_id: CT_A, contact_id: null, address: "12 Example Oak Street", city: "Pace", state: "FL", property_type: "single_family", bedrooms: 3, bathrooms: 2, square_feet: 1850, list_price: 450000, lifecycle_stage: "pre_listing", status: "draft" },
        { id: L_A2, brokerage_id: TA, agent_id: AG_OWN, address: "4 Sample Pine Court", city: "Milton", state: "FL", list_price: 380000, status: "draft" },
      ],
      cma_reports: [
        { id: CMA_RA, brokerage_id: TA, listing_id: L_A, contact_id: CT_A, agent_id: AG_OWN, property_address: "12 Example Oak Street, Pace, FL", property_type: "single_family", bedrooms: 3, bathrooms: 2, square_feet: 1850, recommended_price: 432500, price_range_low: 410000, price_range_high: 455000, market_conditions: "balanced", quality_score: 0, status: "presented", presented_at: ago(40), created_at: ago(48) },
        { id: CMA_RA2, brokerage_id: TA, listing_id: L_A2, contact_id: CT_A, agent_id: AG_OWN, property_address: "4 Sample Pine Court, Milton, FL", recommended_price: 371000, price_range_low: 360000, price_range_high: 385000, quality_score: 0, status: "draft", created_at: ago(48) },
      ],
      cma_comparables: [
        { id: u("c", 81), cma_id: CMA_RA, address: "8 Example Lane", sale_price: 429000, list_price: 435000, bedrooms: 3, bathrooms: 2, square_feet: 1800, sale_date: "2026-10-14", ai_score: null, ai_rationale: null, risk_flags: null, coaching_insight: null },
        { id: u("c", 82), cma_id: CMA_RA, address: "31 Example Court", sale_price: 438000, list_price: 440000, bedrooms: 3, bathrooms: 2, square_feet: 1900, sale_date: "2026-09-02", ai_score: null, ai_rationale: null, risk_flags: null, coaching_insight: null },
        { id: u("c", 84), cma_id: CMA_RA2, address: "2 Sample Way", sale_price: 368000, bedrooms: 3, bathrooms: 2, square_feet: 1500, sale_date: "2026-08-20", ai_score: null, ai_rationale: null, risk_flags: null, coaching_insight: null },
      ],
      pricing_history: [{ id: u("6", 81), brokerage_id: TA, listing_id: L_A, price: 450000, price_type: "list", recorded_at: ago(72), notes: null }],
      ai_comp_scores: [], price_predictions: [], price_trend_alerts: [], comp_risk_flags: [], lifecycle_events: [], ai_tool_usage: [],
      teams: [], team_members: [], locations: [], user_office_grants: [], transaction_coordinators: [], transactions: [], transaction_assignments: [],
      contacts: [
        { id: CT_A, brokerage_id: TA, contact_user_id: U_PORTAL, email: null },
        { id: CT_B, brokerage_id: TA, contact_user_id: U_BUYERC, email: null },
      ],
      portal_contact_invites: [], property_upgrades: [], seller_intakes: [],
      // The listing's agreement — NOT yet executed (the agent's working draft) — and a net sheet saved before any signature.
      listing_agreements: [{ id: AGR_A, brokerage_id: TA, listing_id: L_A, seller_contact_id: CT_A, agreement_type: "listing", listing_commission_rate: 2.75, buyer_commission_rate: 2.5, total_commission_rate: 5.25, commission_is_flat_fee: false, commission_flat_amount: null, seller_transaction_fee: 395, has_commission_adjustment: true, adjustment_type: "repeat_client", adjustment_value: 0.25, adjustment_value_type: "percent", adjustment_notes: "Agreed after the walkthrough.", esign_status: "sent", fully_executed_at: null, created_at: ago(30) }],
      net_sheet_calculations: [{ id: NS_A, brokerage_id: TA, listing_id: L_A, contact_id: CT_A, agent_id: AG_OWN, sale_price: 440000, listing_commission_rate: 2.75, buyer_commission_rate: 2.5, mortgage_payoff_amount: 210000, net_proceeds: 401000, created_at: ago(20) }],
    }, { stampCreatedAt: true, uuidIds: true })
    const wasMem = G.__W159D.mem
    G.__W159D.mem = rw
    const SC = await tryLoad("app/actions/seller-cma.ts")
    const PP = await tryLoad("lib/pricing/predictive-pricing.ts")
    const CE = await tryLoad("lib/cma/ai-cma-engine.ts")
    const snap = () => JSON.stringify(rw.tables)
    const calls = () => (G.__W159D.modelCalls ?? []).length
    const as = async (userId: string | null, f: () => Promise<any>) => { G.__W159D.sessionUser = userId ? { id: userId } : null; try { return await drive(f) } finally { G.__W159D.sessionUser = null } }
    /** One attempt: the door's answer, the model calls it made and whether ANY row of ANY table changed. */
    const attempt = async (userId: string | null, f: () => Promise<any>) => { const s0 = snap(), c0 = calls(); const r = await as(userId, f); return { r: r.r, threw: r.threw, calls: calls() - c0, changed: snap() !== s0 } }
    const PRICE = /\$?\s?4[0-9]{2},?[0-9]{3}/
    if (!fn(SC, "triggerPricePrediction") || !fn(SC, "triggerAICompScoring")) check("R2E-08 — the seller-pricing doors are loadable (app/actions/seller-cma.ts)", false)
    else {
      // NEGATIVE — another tenant's seat (its OWNER, the widest seat a tenant has) names tenant A's listing.
      const xp = await attempt(U_BOWNER, () => SC.triggerPricePrediction(L_A))
      check("R2E-08 NEGATIVE (red at head 5ef96e983) — tenant B's seat asking a price for tenant A's listing gets 'not found': 0 model calls, 0 rows written anywhere, no price returned",
        xp.r?.success === false && /not found/i.test(String(xp.r?.error)) && xp.r?.predictedPrice === undefined && xp.calls === 0 && !xp.changed && !PRICE.test(JSON.stringify(xp.r ?? {})), { r: xp.r ?? xp.threw, calls: xp.calls, changed: xp.changed })
      const xs = await attempt(U_BOWNER, () => SC.triggerAICompScoring(CMA_RA, L_A))
      check("R2E-08 NEGATIVE (red at head 5ef96e983) — tenant B's seat scoring tenant A's CMA changes 0 rows (no comparable, no quality score, no score row) and calls no model",
        xs.r?.success === false && xs.calls === 0 && !xs.changed && rw.tables.cma_comparables.every((c) => c.ai_score === null) && rw.tables.cma_reports.every((c) => c.quality_score === 0), { r: xs.r ?? xs.threw, calls: xs.calls, changed: xs.changed })
      // NEGATIVE — same tenant, not staff.
      const vend = await attempt(U_VEND, () => SC.triggerPricePrediction(L_A))
      const port = await attempt(U_PORTAL, () => SC.triggerAICompScoring(CMA_RA, L_A))
      check("R2E-08 NEGATIVE — a vendor seat and a client-portal seat of the SAME tenant are refused (0 model calls, 0 rows)",
        vend.r?.success === false && port.r?.success === false && /staff/i.test(String(vend.r?.error)) && /staff/i.test(String(port.r?.error)) && vend.calls + port.calls === 0 && !vend.changed && !port.changed, { vend: vend.r ?? vend.threw, port: port.r ?? port.threw })
      const comp = await attempt(U_COMP, () => SC.triggerPricePrediction(L_A))
      check("R2E-08 NEGATIVE — the compliance officer reviews pricing but does not spend or write it (read-only seat): refused, 0 model calls, 0 rows",
        comp.r?.success === false && /compliance officer/i.test(String(comp.r?.error)) && comp.calls === 0 && !comp.changed, comp.r ?? comp.threw)
      // NEGATIVE — same tenant, staff, but no reach over THIS listing.
      const peerP = await attempt(U_PEER, () => SC.triggerPricePrediction(L_A))
      const peerS = await attempt(U_PEER, () => SC.triggerAICompScoring(CMA_RA, L_A))
      check("R2E-08 NEGATIVE — a same-tenant agent without reach over the listing (another agent's listing) is refused by the one listing reach rule, both doors (0 model calls, 0 rows)",
        peerP.r?.success === false && peerS.r?.success === false && /listing's agent/i.test(String(peerP.r?.error)) && peerP.calls + peerS.calls === 0 && !peerP.changed && !peerS.changed, { p: peerP.r ?? peerP.threw, s: peerS.r ?? peerS.threw })
      // NEGATIVE — the listing's own agent, but a CMA that belongs to a DIFFERENT listing.
      const mism = await attempt(U_OWN, () => SC.triggerAICompScoring(CMA_RA2, L_A))
      check("R2E-08 NEGATIVE — a cmaId that belongs to a different listing is refused even for the listing's own agent (0 model calls, 0 rows)",
        mism.r?.success === false && /not found/i.test(String(mism.r?.error)) && mism.calls === 0 && !mism.changed, mism.r ?? mism.threw)
      const anon = await attempt(null, () => SC.triggerPricePrediction(L_A))
      check("R2E-08 NEGATIVE — no session, no prediction (0 model calls, 0 rows)", anon.r?.success === false && anon.calls === 0 && !anon.changed, anon.r ?? anon.threw)
      // THE LIB — a cron or any other caller that resolved a tenant itself: the tenant is pinned INSIDE the library too.
      const libP = fn(PP, "generatePricePrediction") ? await attempt(null, () => PP.generatePricePrediction(L_A, TB, U_BOWNER)) : null
      const libS = fn(CE, "scoreAllComps") ? await attempt(null, () => CE.scoreAllComps(CMA_RA, L_A, TB, U_BOWNER)) : null
      check("R2E-08 NEGATIVE (red at head 5ef96e983) — the libraries pin the tenant themselves: generatePricePrediction / scoreAllComps called with tenant B on tenant A's listing and CMA find nothing (0 model calls, 0 rows)",
        !!libP && !!libS && libP.r?.success === false && libS.r?.success === false && libP.calls + libS.calls === 0 && !libP.changed && !libS.changed, { p: libP?.r ?? libP?.threw, s: libS?.r ?? libS?.threw })
      // POSITIVE — the listing's own agent.
      const own = await attempt(U_OWN, () => SC.triggerPricePrediction(L_A))
      const preds = rw.tables.price_predictions ?? []
      const hist = (rw.tables.pricing_history ?? []).filter((h) => h.price_type === "prediction")
      const call = (G.__W159D.modelCalls ?? []).at(-1)
      check("R2E-08 POSITIVE — the listing's own agent gets a prediction: ONE model call (on the listing's tenant), the price returned, every row written stamped with the listing's tenant and listing",
        own.r?.success === true && own.r?.predictedPrice === 440000 && own.calls === 1 && call?.brokerageId === TA && /432,500/.test(String(call?.prompt)) && preds.length === 1 && preds.every((p) => p.brokerage_id === TA && p.listing_id === L_A) && hist.length === 1 && hist.every((h) => h.brokerage_id === TA && h.listing_id === L_A), { r: own.r ?? own.threw, calls: own.calls, preds, hist })
      const again = await attempt(U_OWN, () => SC.triggerPricePrediction(L_A))
      check("R2E-08 — the spend is bounded: asking again inside PRICE_PREDICTION_FRESH_HOURS returns the stored prediction with 0 model calls and 0 rows written",
        again.r?.success === true && again.r?.predictedPrice === 440000 && again.calls === 0 && !again.changed && (fn(PP, "generatePricePrediction") && PP.PRICE_PREDICTION_FRESH_HOURS === 24), { r: again.r ?? again.threw, calls: again.calls, changed: again.changed })
      const ownS = await attempt(U_OWN, () => SC.triggerAICompScoring(CMA_RA, L_A))
      const compsA = rw.tables.cma_comparables.filter((c) => c.cma_id === CMA_RA), compsA2 = rw.tables.cma_comparables.filter((c) => c.cma_id === CMA_RA2)
      check("[control] the listing's own agent CAN score its CMA: one model call per comparable, each comparable of THIS CMA updated, its quality score set, every score and flag row stamped with the tenant — and the other listing's CMA untouched",
        ownS.r?.success === true && ownS.r?.scored === 2 && ownS.calls === 2 && compsA.every((c) => c.ai_score === 72) && compsA2.every((c) => c.ai_score === null) && rw.tables.cma_reports.find((c) => c.id === CMA_RA)?.quality_score === 72 && rw.tables.cma_reports.find((c) => c.id === CMA_RA2)?.quality_score === 0 && (rw.tables.ai_comp_scores ?? []).length === 2 && (rw.tables.ai_comp_scores ?? []).every((s) => s.brokerage_id === TA) && (rw.tables.comp_risk_flags ?? []).every((f) => f.brokerage_id === TA), { r: ownS.r ?? ownS.threw, calls: ownS.calls })
      const ownS2 = await attempt(U_OWN, () => SC.triggerAICompScoring(CMA_RA, L_A))
      check("R2E-08 — comp scoring stays bounded: a comparable already scored is never sent to the model again (0 model calls on a re-run)", ownS2.r?.success === true && ownS2.calls === 0 && ownS2.r?.scored === 0, ownS2.r ?? ownS2.threw)
      // Source: every service-client read and write in the two libraries names the tenant (stripped source — a tombstone is not a call).
      /** Each query chain of a source text: from `.from(` through every continuation line (a line starting with "." or inside
       *  an open bracket) — the statement, not the code after it. */
      const chains = (text: string) => text.split(/(?=\.from\(\s*")/).slice(1).map((chunk) => {
        const lines = chunk.split("\n"); let out = lines[0], depth = 0
        const bump = (l: string) => { for (const ch of l) { if ("({[".includes(ch)) depth++; else if (")}]".includes(ch)) depth-- } }
        bump(lines[0])
        for (let k = 1; k < lines.length; k++) { if (depth <= 0 && !/^\s*\./.test(lines[k])) break; out += "\n" + lines[k]; bump(lines[k]) }
        return out
      })
      const loose = (text: string, exempt: RegExp) => chains(text).filter((s) => !/brokerage_id/.test(s) && !exempt.test(s))
      const stmts = (f: string) => chains(src(f))
      const ppLoose = loose(src("lib/pricing/predictive-pricing.ts"), /\.insert\(/)
      const ceLoose = loose(src("lib/cma/ai-cma-engine.ts"), /\.insert\(|"cma_comparables"/)
      const specimen = `const { data } = await supabase\n    .from("listings")\n    .select("*")\n    .eq("id", listingId)\n    .single()\n  const next = { brokerage_id: 1 }\n  await supabase.from("cma_reports").select("id").eq("id", x).eq("brokerage_id", b)\n`
      check("[control] the unpinned-read finder sees a bare-id read in a specimen (and not the pinned one beside it, nor the brokerage_id on the NEXT line)",
        loose(specimen, /x^/).length === 1 && /"listings"/.test(loose(specimen, /x^/)[0] ?? ""))
      check("R2E-08 — every read and update in lib/pricing/predictive-pricing.ts and lib/cma/ai-cma-engine.ts names the tenant (inserts STAMP it; cma_comparables, which has no tenant column, is keyed by the gated CMA)",
        stmts("lib/pricing/predictive-pricing.ts").length >= 5 && stmts("lib/cma/ai-cma-engine.ts").length >= 6 && ppLoose.length === 0 && ceLoose.length === 0 && /\.eq\("cma_id", cma\.id\)\s*\.select\("id"\)/.test(src("lib/cma/ai-cma-engine.ts")), { ppLoose: ppLoose.map((s) => s.slice(0, 90)), ceLoose: ceLoose.map((s) => s.slice(0, 90)) })
    }

    // ═══ R2E-15a — the CMA / net-sheet / pricing READS: a staff seat with reach, or the listing's own seller (seller's view) ══════
    section("R2E-15a · the listing's CMA, net-sheet and pricing reads — no commission terms to a vendor or a contact seat; the seller sees only what is theirs")
    if (!fn(SC, "loadCMAPageData") || !fn(SC, "loadNetSheetPageData") || !fn(SC, "loadPricingPageData") || !fn(SC, "loadCMAReportById")) check("R2E-15a — the listing loaders are loadable (app/actions/seller-cma.ts)", false)
    else {
      /** The commission-term finder: a NUMBER under any agreement/net-sheet commission-term key anywhere in what came back. */
      const TERMS = /"(listing_commission_rate|buyer_commission_rate|total_commission_rate|commission_flat_amount|seller_transaction_fee|adjustment_value)":\s*[0-9]/
      const COACH = /"(coaching_insight|ai_rationale)":\s*"/
      const hasTerms = (x: unknown) => TERMS.test(JSON.stringify(x ?? {}))
      const read = async (userId: string | null, f: () => Promise<any>) => { const s0 = snap(); const r = await as(userId, f); return { r: r.r, threw: r.threw, changed: snap() !== s0 } }
      const refused = (x: { r: any; threw: string | null }) => x.threw !== null && !hasTerms(x.r)
      // POSITIVE CONTROL FIRST — the listing's own agent sees every term, the coaching and the saved sheet (the finders are not blind).
      const oC = await read(U_OWN, () => SC.loadCMAPageData(L_A)), oN = await read(U_OWN, () => SC.loadNetSheetPageData(L_A)), oP = await read(U_OWN, () => SC.loadPricingPageData(L_A))
      check("[control] R2E-15a — the listing's own agent reads the CMA tab with the agreement's terms and the model's coaching, the net sheet, and the pricing tab (the term and coaching finders SEE them)",
        hasTerms(oC.r) && COACH.test(JSON.stringify(oC.r ?? {})) && oC.r?.agreement?.adjustment_notes === "Agreed after the walkthrough." && Object.keys(oC.r?.compScores ?? {}).length === 2 && oN.r?.latestNetSheet?.id === NS_A && hasTerms(oN.r) && oP.r?.latestPrediction?.predicted_price === 440000 && !oC.changed,
        { c: oC.r ?? oC.threw, n: oN.r ?? oN.threw, p: oP.r ?? oP.threw })
      const cO = await read(U_COMP, () => SC.loadCMAPageData(L_A))
      check("[control] R2E-15a — the compliance officer REVIEWS: the CMA tab reads (the reach rule's tenant-wide review), though the pricing doors refuse it a write",
        hasTerms(cO.r) && cO.threw === null, cO.r ? "read" : cO.threw)
      // NEGATIVES — a vendor seat and a contact seat of the SAME tenant (red at head 5ef96e983: both were handed the terms).
      const vC = await read(U_VEND, () => SC.loadCMAPageData(L_A)), vN = await read(U_VEND, () => SC.loadNetSheetPageData(L_A))
      check("R2E-15a NEGATIVE (red at head 5ef96e983) — a VENDOR seat of the same tenant gets no commission term, no net sheet and no coaching from the CMA or net-sheet tab: refused",
        refused(vC) && refused(vN) && !COACH.test(JSON.stringify(vC.r ?? {})) && /seller/i.test(String(vC.threw)), { c: vC.r ?? vC.threw, n: vN.r ?? vN.threw })
      const bC = await read(U_BUYERC, () => SC.loadCMAPageData(L_A)), bN = await read(U_BUYERC, () => SC.loadNetSheetPageData(L_A))
      check("R2E-15a NEGATIVE (red at head 5ef96e983) — a CONTACT seat of the same tenant who is not this listing's seller gets nothing: refused 'not found', no term",
        refused(bC) && refused(bN) && /not found/i.test(String(bC.threw)), { c: bC.r ?? bC.threw, n: bN.r ?? bN.threw })
      const vI = await read(U_VEND, () => SC.loadCMAReportById(CMA_RA)), vP = await read(U_VEND, () => SC.loadPricingPageData(L_A))
      check("R2E-15a NEGATIVE (red at head 5ef96e983) — the by-id CMA loader and the pricing tab refuse the vendor seat too (the same terms behind a tenant check alone)",
        vI.r?.success === false && vI.r?.error === "cma_not_found" && !hasTerms(vI.r) && refused(vP) && !/440000/.test(JSON.stringify(vP.r ?? {})), { i: vI.r ?? vI.threw, p: vP.r ?? vP.threw })
      const pC = await read(U_PEER, () => SC.loadCMAPageData(L_A)), xC = await read(U_BOWNER, () => SC.loadCMAPageData(L_A)), nC = await read(null, () => SC.loadNetSheetPageData(L_A))
      check("R2E-15a NEGATIVE — a same-tenant agent without reach over the listing, another tenant's owner and no session are all refused (the one listing reach rule; 'not found' across tenants)",
        refused(pC) && /listing's agent/i.test(String(pC.threw)) && refused(xC) && /not found/i.test(String(xC.threw)) && refused(nC), { peer: pC.threw, other: xC.threw, anon: nC.threw })
      // THE SELLER'S VIEW — the listing's own seller, agreement NOT executed: the presented CMA without coaching, no term, no sheet.
      const sC = await read(U_PORTAL, () => SC.loadCMAPageData(L_A)), sN = await read(U_PORTAL, () => SC.loadNetSheetPageData(L_A)), sP = await read(U_PORTAL, () => SC.loadPricingPageData(L_A)), sI = await read(U_PORTAL, () => SC.loadCMAReportById(CMA_RA))
      check("R2E-15a — the listing's OWN seller sees the presented CMA and its comparables WITHOUT the model's score, rationale, flags or coaching, and NO commission term while the agreement is unexecuted (the agent's draft)",
        sC.threw === null && sC.r?.cma?.id === CMA_RA && sC.r?.comparables?.length === 2 && sC.r.comparables.every((c: Row) => c.ai_score === null && c.coaching_insight === null && c.ai_rationale === null) && Object.keys(sC.r?.compScores ?? {}).length === 0 && (sC.r?.riskFlags ?? []).length === 0 && sC.r?.agreement === null && !hasTerms(sC.r) && !COACH.test(JSON.stringify(sC.r)),
        sC.r ?? sC.threw)
      check("R2E-15a — the seller's net-sheet view: the presented CMA's price points, no agreement, no saved sheet (its commission was an example rate); the pricing tab (a model's price and alerts) is empty; the by-id CMA agrees",
        sN.threw === null && sN.r?.recommendedPrice === 432500 && sN.r?.agreement === null && sN.r?.latestNetSheet === null && !hasTerms(sN.r) && sP.threw === null && sP.r?.latestPrediction === null && (sP.r?.priceHistory ?? []).length === 0 && (sP.r?.activeAlerts ?? []).length === 0 && sI.r?.success === true && sI.r?.data?.agreement === null && !hasTerms(sI.r) && !COACH.test(JSON.stringify(sI.r ?? {})),
        { n: sN.r ?? sN.threw, p: sP.r ?? sP.threw, i: sI.r ?? sI.threw })
      // The agreement EXECUTES — now its terms are the seller's own: kept (rates, fee, adjustment), the staff note dropped.
      const agr = rw.tables.listing_agreements.find((a) => a.id === AGR_A)!
      agr.fully_executed_at = ago(10); agr.esign_status = "fully_executed"
      const eC = await read(U_PORTAL, () => SC.loadCMAPageData(L_A)), eN1 = await read(U_PORTAL, () => SC.loadNetSheetPageData(L_A))
      rw.tables.net_sheet_calculations.push({ id: u("8", 82), brokerage_id: TA, listing_id: L_A, contact_id: CT_A, agent_id: AG_OWN, sale_price: 440000, listing_commission_rate: 2.75, buyer_commission_rate: 2.5, mortgage_payoff_amount: 210000, net_proceeds: 401100, created_at: ago(5) })
      const eN2 = await read(U_PORTAL, () => SC.loadNetSheetPageData(L_A))
      check("R2E-15a — once the agreement is EXECUTED the seller sees its terms (they are the seller's own) without the staff note; a sheet saved BEFORE the signature stays withheld, one saved on the signed terms is shown",
        eC.r?.agreement?.listing_commission_rate === 2.75 && eC.r?.agreement?.adjustment_value === 0.25 && eC.r?.agreement?.adjustment_value_type === "percent" && eC.r?.agreement?.adjustment_notes === null && eN1.r?.latestNetSheet === null && eN2.r?.latestNetSheet?.id === u("8", 82),
        { c: eC.r?.agreement ?? eC.threw, n1: eN1.r?.latestNetSheet ?? eN1.threw, n2: eN2.r?.latestNetSheet ?? eN2.threw })
      // A CMA the agent has NOT presented is the agent's working copy: the seller does not see it (nor its comparables).
      const cmaRow = rw.tables.cma_reports.find((c) => c.id === CMA_RA)!
      const keep = { status: cmaRow.status, presented_at: cmaRow.presented_at }
      cmaRow.status = "draft"; cmaRow.presented_at = null
      const dC = await read(U_PORTAL, () => SC.loadCMAPageData(L_A)), dI = await read(U_PORTAL, () => SC.loadCMAReportById(CMA_RA)), dO = await read(U_OWN, () => SC.loadCMAPageData(L_A))
      Object.assign(cmaRow, keep)
      check("R2E-15a NEGATIVE — a CMA the agent has not presented is withheld from the seller (no report, no comparables, the by-id loader 'not found') while the agent still reads it",
        dC.threw === null && dC.r?.cma === null && (dC.r?.comparables ?? []).length === 0 && dI.r?.success === false && dI.r?.error === "cma_not_found" && dO.r?.cma?.id === CMA_RA,
        { c: dC.r ?? dC.threw, i: dI.r ?? dI.threw })
      // The vendor stays refused after the signature — an executed agreement is the SELLER's, not every seat's.
      const vE = await read(U_VEND, () => SC.loadNetSheetPageData(L_A))
      check("R2E-15a NEGATIVE — after the signature the vendor seat is still refused (an executed agreement is the seller's own, not the tenant's every seat)", refused(vE), vE.r ?? vE.threw)
    }

    // ═══ R2E census follow-up — the two remaining WRITE doors in seller-cma.ts (net sheet, price alert) and the CMA's market read ═══
    section("R2E census follow-up · saveNetSheet and resolvePriceTrendAlert — a staff seat with reach over THIS listing; the seller contact derived; figures validated; rows counted")
    if (!fn(SC, "saveNetSheet") || !fn(SC, "resolvePriceTrendAlert")) check("R2E census — the two write doors are loadable (app/actions/seller-cma.ts)", false)
    else {
      const AL_A = u("5", 81), AL_B = u("5", 82), L_B = u("7", 83)
      rw.tables.price_trend_alerts = rw.tables.price_trend_alerts ?? []
      rw.tables.price_trend_alerts.push(
        { id: AL_A, brokerage_id: TA, listing_id: L_A, alert_type: "price_too_high", severity: "medium", message: "The list price sits above the predicted price.", recommended_action: null, is_resolved: false, resolved_at: null },
        { id: AL_B, brokerage_id: TB, listing_id: L_B, alert_type: "market_shift", severity: "low", message: "Another brokerage's alert.", recommended_action: null, is_resolved: false, resolved_at: null },
      )
      const sheets = () => (rw.tables.net_sheet_calculations ?? []).length
      const write = async (userId: string | null, f: () => Promise<any>) => { const s0 = snap(), n0 = sheets(); const r = await as(userId, f); return { r: r.r, threw: r.threw, changed: snap() !== s0, rows: sheets() - n0 } }
      const ok0 = (x: { r: any; changed: boolean }) => x.r?.success !== true && !x.changed
      const NS = (contactId: string, extra: Record<string, unknown> = {}) => () => SC.saveNetSheet({ listingId: L_A, contactId, salePrice: 445000, closingCosts: 4100, ...extra })
      // NEGATIVES — net sheet.
      const nV = await write(U_VEND, NS("")), nC = await write(U_BUYERC, NS(CT_B)), nP = await write(U_PEER, NS(CT_A))
      check("R2E census NEGATIVE (red at head 81cbac4a8) — saveNetSheet refuses a VENDOR seat and a CONTACT seat of the same tenant (each with a lingering agents row): no sheet, 0 rows anywhere",
        ok0(nV) && ok0(nC) && /staff/i.test(String(nV.r?.error)) && /staff/i.test(String(nC.r?.error)), { v: nV.r ?? nV.threw, c: nC.r ?? nC.threw })
      check("R2E census NEGATIVE (red at head 81cbac4a8) — saveNetSheet refuses a same-tenant agent without reach over the listing (the one listing reach rule): 0 rows",
        ok0(nP) && /listing's agent/i.test(String(nP.r?.error)), nP.r ?? nP.threw)
      const nX = await write(U_BOWNER, NS(CT_A)), nComp = await write(U_COMP, NS(CT_A)), nAnon = await write(null, NS(CT_A))
      check("R2E census NEGATIVE — saveNetSheet refuses another tenant's owner on this listing ('not found'), the compliance officer (reviews, does not write) and no session: 0 rows",
        ok0(nX) && /not found/i.test(String(nX.r?.error)) && ok0(nComp) && /compliance officer/i.test(String(nComp.r?.error)) && ok0(nAnon), { x: nX.r, comp: nComp.r, anon: nAnon.r })
      const nWrongC = await write(U_OWN, NS(CT_B)), nNeg = await write(U_OWN, NS("", { closingCosts: -25000 })), nRate = await write(U_OWN, NS("", { listingCommissionRate: 250 }))
      check("R2E census NEGATIVE (red at head 81cbac4a8) — even the listing's own agent cannot name a contact who is not THIS listing's seller, nor save a negative closing cost (it would RAISE the seller's net) or a 250% rate: 0 rows",
        ok0(nWrongC) && /not this listing's seller/i.test(String(nWrongC.r?.error)) && ok0(nNeg) && /closing-cost quote/i.test(String(nNeg.r?.error)) && ok0(nRate) && /percentage/i.test(String(nRate.r?.error)), { wrongContact: nWrongC.r, negative: nNeg.r, rate: nRate.r })
      // POSITIVE — the listing's own agent; the contact is derived from the listing, the commission from the EXECUTED agreement.
      const nOwn = await write(U_OWN, NS("", { listingCommissionRate: 3 }))
      const saved = (rw.tables.net_sheet_calculations ?? []).find((s) => s.id === nOwn.r?.netSheetId)
      // The signed rate is DERIVED by the kernel's own rule from the executed agreement (total less the recorded concession) — not pinned here.
      const NSC = await tryLoad("lib/offers/net-sheet-calc.ts")
      const signedPct = fn(NSC, "signedCommissionFromAgreement") ? NSC.signedCommissionFromAgreement(rw.tables.listing_agreements.find((a) => a.id === AGR_A), 445000)?.ratePct : undefined
      check("R2E census POSITIVE — the listing's own agent saves ONE sheet: stamped with the listing's tenant and listing, the contact DERIVED as the listing's seller, its agent row, and the commission the kernel computes from the EXECUTED agreement (the typed 3% ignored)",
        nOwn.r?.success === true && nOwn.rows === 1 && !!saved && saved.brokerage_id === TA && saved.listing_id === L_A && saved.contact_id === CT_A && saved.agent_id === AG_OWN && typeof signedPct === "number" && signedPct !== 3 && saved.listing_commission_rate === signedPct, { r: nOwn.r ?? nOwn.threw, signedPct, rate: saved?.listing_commission_rate })
      // NEGATIVES — price alert.
      const open = () => rw.tables.price_trend_alerts.filter((a) => a.is_resolved === false).map((a) => a.id).sort().join(",")
      const before = open()
      const aV = await write(U_VEND, () => SC.resolvePriceTrendAlert(AL_A)), aC = await write(U_BUYERC, () => SC.resolvePriceTrendAlert(AL_A)), aS = await write(U_PORTAL, () => SC.resolvePriceTrendAlert(AL_A))
      check("R2E census NEGATIVE (red at head 81cbac4a8) — resolvePriceTrendAlert refuses a VENDOR seat, a CONTACT seat and even the listing's own SELLER (a staff act): the alert stays open, 0 rows",
        ok0(aV) && ok0(aC) && ok0(aS) && /staff/i.test(String(aV.r?.error)) && open() === before, { v: aV.r ?? aV.threw, c: aC.r ?? aC.threw, s: aS.r ?? aS.threw })
      const aP = await write(U_PEER, () => SC.resolvePriceTrendAlert(AL_A))
      check("R2E census NEGATIVE (red at head 81cbac4a8) — a same-tenant agent without reach over the alert's listing cannot resolve it: 0 rows",
        ok0(aP) && /listing's agent/i.test(String(aP.r?.error)) && open() === before, aP.r ?? aP.threw)
      const aX = await write(U_OWN, () => SC.resolvePriceTrendAlert(AL_B)), aXB = await write(U_BOWNER, () => SC.resolvePriceTrendAlert(AL_A)), aComp = await write(U_COMP, () => SC.resolvePriceTrendAlert(AL_A))
      check("R2E census NEGATIVE — another tenant's alert id is 'Alert not found' (both directions) and the compliance officer does not resolve: 0 rows",
        ok0(aX) && /not found/i.test(String(aX.r?.error)) && ok0(aXB) && /not found/i.test(String(aXB.r?.error)) && ok0(aComp) && open() === before, { x: aX.r, xb: aXB.r, comp: aComp.r })
      // POSITIVE — the listing's own agent resolves exactly its alert; the other brokerage's alert is untouched.
      const aOwn = await write(U_OWN, () => SC.resolvePriceTrendAlert(AL_A))
      const rowA = rw.tables.price_trend_alerts.find((a) => a.id === AL_A), rowB = rw.tables.price_trend_alerts.find((a) => a.id === AL_B)
      check("R2E census POSITIVE — the listing's own agent resolves ITS alert (one row, counted) and another brokerage's alert stays open",
        aOwn.r?.success === true && rowA?.is_resolved === true && !!rowA?.resolved_at && rowB?.is_resolved === false, { r: aOwn.r ?? aOwn.threw, rowA, rowB })
      // The CMA report's market read — market_data is tenant-OWNED (brokerage_id NOT NULL → brokerages), so it is pinned.
      const mk = src("lib/cma/ai-cma-report.ts")
      const mkStart = mk.indexOf("async function analyzeMarketTrends"), mkBody = mkStart < 0 ? "" : mk.slice(mkStart, mk.indexOf("\n}\n", mkStart))
      const mdAt = mkBody.indexOf('.from("market_data")'), mdRead = mdAt < 0 ? "" : mkBody.slice(mdAt, mkBody.indexOf(".limit(", mdAt) + 1)
      check("[control] the market-read finder sees the market_data query inside analyzeMarketTrends (it is not blind)", /"market_data"/.test(mdRead) && /"city"/.test(mdRead))
      check("R2E census — generateCmaReport's market_data read is pinned to the report's tenant (market_data.brokerage_id is NOT NULL, foreign key to brokerages: tenant-owned, not shared reference data), and the call passes the verified tenant",
        /\.eq\("brokerage_id", brokerageId\)/.test(mdRead) && /analyzeMarketTrends\(params, supabase, cmaBrokerageId\)/.test(mk) && /"market_data":\s*\{\s*"brokerage_id":\s*"brokerages"/.test(readFileSync(join(ROOT, "scripts/schema-fk-map.ts"), "utf8")), mdRead.slice(0, 300))
    }
    G.__W159D.mem = wasMem
  }

  console.log(`\n${passed} passed, ${failed} failed`)
  console.log(failed === 0 ? "WAVE159_D_PASS" : "WAVE159_D_FAIL")
  console.log("BLIND SPOTS:")
  console.log("  · SIMULATED: in-memory database (the drip's inner join emulated); the email, the section/buyer renderers, the narration and")
  console.log("    the CMA-reel enqueue are counted stubs. No video is rendered: 'playable' is the resolver's verdict on fixture URLs.")
  console.log("  · The booking chain's missing-information wiring is read from stripped source; its box-kit step (planBoxKitForChain) is")
  console.log("    driven with a fixture provider and fixture font/host (no provider is contracted; no byte is uploaded).")
  console.log("  · QR: the decoder reads the PDF's own VECTOR modules (versions 1–6, level M) — not an optical scan of a printed raster.")
  console.log("    Nothing re-enters the chain when a person approves the seventh piece: the guard calls it again by hand (CROSS-LANE).")
  console.log("  · A chapter whose clip is not verified playable waits REEL_WAIT_HOURS, then goes as the delivery-safe alternate without")
  console.log("    the clip (said on its receipt) — the 159V rendition contract (MIME, duration, captions, expiry) is not read here.")
  console.log("  · The old-day finder knows month-day, day-month, M/D and a changed weekday — not 'tomorrow' or 'in three days'.")
  console.log("  · The box kit's `pricing: \"authorized\"` composition is driven pure; no door renders an authorized box piece yet.")
  console.log("  · The leave-behind booklet's QR keeps the agent's public page (W157-48) — only the box kit and the emails open the packet.")
  console.log("  · The private meeting reel's playback door (/api/documents/open admitting personal-videos) is not exercised here.")
  console.log("  · The unique keys of m1354 are an OWNER SQL PACKET (not applied): the duplicate-series rule is the sender's read until then.")
  process.exit(failed === 0 ? 0 : 1)
}
main()
