#!/usr/bin/env tsx
/**
 * scripts/wave159-y1b-guard.ts — wave 159, round Y, lane Y1B. THE SELLER'S CHAPTERS COME FROM THE APPROVED DECK AND GO OUT ABOUT EVERY
 * OTHER DAY, COMPRESSED (never dropped) WHEN THE APPOINTMENT IS NEAR. Gates G159-N04, N05, N06 and the clip half of N03, plus the three
 * cross-lane changes lane Y1A handed over (a buyer box refused at every door, narration only from the approved deck, a late intake
 * answer re-lays the kit out).
 *
 * SIMULATED: the database is scripts/in-memory-supabase.ts; getApprovedDeck is answered by a seam the proof controls (Y1A's own proofs
 * drive the real accessor against its documents); the email dispatch, the model, the renderers and the playback fetch are COUNTED stubs
 * (scripts/simulated-playback-fetch.ts serves tiny MP4s — never the network). No send, no provider, no render, no charge.
 *
 *   N04 chapters only from an approved full deck, each carrying its version and hash
 *   N05 appointment >= 7 days: one chapter every other day, before the appointment, one a day, quiet hours, true playback
 *   N06 appointment < 7 days: fewer, longer chapters covering the WHOLE deck, never more than one a day, never after the meeting
 *   N03 a late seller answer makes a new deck version: only unsent chapters follow it, a delivered chapter is never resent
 *
 * RED AT BASE: W159Y1B_ROOT=<certified tree>, run from that directory.
 */
import { existsSync, readFileSync, statSync } from "node:fs"
import { join } from "node:path"
import { pathToFileURL } from "node:url"
import { registerHooks } from "node:module"
import { stripComments, blankStrings } from "./strip-comments"
import { memSupabase, type MemClient, type Row } from "./in-memory-supabase"
import { makeSimulatedPlaybackFetch } from "./simulated-playback-fetch"

const SIMULATED_PLAYBACK = makeSimulatedPlaybackFetch()
const ROOT = process.env.W159Y1B_ROOT || process.cwd()
// The platform's licensed STOCK voice, read from its one definition (lib/did/speech-route.ts NEUTRAL_STOCK_VOICE_ID). A likeness
// clip that records no voice or face id is refused at send by the twin grant (presell-policy readTwinGrantAtSend, DG-02 — proven in
// test:wave158-e). The clips below record the voice id a render records, so the grant is satisfied and each check here judges what
// it was written for, not the grant.
const STOCK_VOICE_ID = (() => { try { return /NEUTRAL_STOCK_VOICE_ID\s*=\s*"([^"]+)"/.exec(readFileSync(join(ROOT, "lib/did/speech-route.ts"), "utf8"))?.[1] ?? null } catch { return null } })()
const ORIGIN = "https://app.test"
process.env.NEXT_PUBLIC_APP_URL = ORIGIN
let passed = 0, failed = 0
const fails: string[] = []
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; console.log(`  \u2713 ${name}`) } else { failed++; fails.push(name); console.log(`  \u2717 ${name}${detail !== undefined ? `\n      ${JSON.stringify(detail)?.slice(0, 900)}` : ""}`) }
}
const section = (s: string) => console.log(`\n=== ${s} ===`)
const src = (f: string) => { const p = join(ROOT, f); return existsSync(p) ? stripComments(readFileSync(p, "utf8")) : "" }
const code = (f: string) => { const p = join(ROOT, f); return existsSync(p) ? blankStrings(stripComments(readFileSync(p, "utf8"))) : "" }

const u = (p: string, n: number) => `${p}${String(n).padStart(7, "0")}-0000-4000-8000-00000015591b`
const B1 = u("b", 1), B2 = u("b", 2)
const U_AGENT = u("a", 1), A1 = u("e", 1), U_APPROVER = u("a", 9)
const C_LONG = u("c", 1), C_SHORT = u("c", 2), C_BUY = u("c", 3), C_NEW = u("c", 4), C_CAP = u("c", 5)
const E_LONG = u("d", 1), E_SHORT = u("d", 2), E_NEW = u("d", 4), E_CAP = u("d", 5)
const P_LONG = u("f", 1), P_SHORT = u("f", 2), P_BUY = u("f", 3), P_NEW = u("f", 4), P_CAP = u("f", 5), P_REFUSED = u("f", 6)
const V_OK = u("9", 1), V_BROKEN = u("9", 2)

// ── seams ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────
const G = globalThis as any
G.__Y1B = { mem: null as MemClient | null, sends: [] as Row[], reelCalls: [] as Row[], sectionRenders: [] as string[], buyerRenders: [] as string[], narrations: [] as string[], approvedDeck: null as null | ((i: Row) => Row | Promise<Row>) }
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
G.__Y1B.service = () => joined(G.__Y1B.mem)
const real = (rel: string) => JSON.stringify(pathToFileURL(join(ROOT, rel)).href)

const BY_SPEC: Record<string, string> = {
  "server-only": "export {}",
  "@/lib/supabase/service": "export function createServiceClient(){ return globalThis.__Y1B.service() }",
  // R2E-08 (the seller-pricing doors): the SESSION client is the same in-memory database with the seat the proof names signed in.
  "@/lib/supabase/server": "export async function createClient(){ const M = globalThis.__Y1B; const s = M.service(); return new Proxy(s, { get(t, p){ if (p === 'auth') return { getUser: async () => M.sessionUser ? { data: { user: M.sessionUser }, error: null } : { data: { user: null }, error: { message: 'no session' } } }; return t[p] } }) }; export { createClient as createServerClient }",
  // THE MODEL — SIMULATED and COUNTED (no provider is called). A comparable prompt gets a score; anything else a price prediction.
  "@/lib/ai": "export async function generateAIResponse(o){ const M = globalThis.__Y1B; (M.modelCalls ??= []).push({ feature: o?.metadata?.feature ?? null, brokerageId: o?.metadata?.brokerageId ?? null, prompt: String(o?.prompt ?? '') }); return { text: /comp analyst/.test(String(o?.prompt)) ? JSON.stringify({ score: 72, confidence_level: 'high', rationale: 'Close in size and age, sold recently.', risk_flags: ['older sale'], coaching_insight: 'Lead with this comparable.' }) : JSON.stringify({ predicted_price: 440000, confidence_score: 70, trend_direction: 'stable', trend_percentage: 1.5, days_to_sell_estimate: 30, market_factors: { supply_demand: 'balanced' } }) } }",
  "@/lib/providers/dispatch": "export async function dispatchEmail(p){ const M = globalThis.__Y1B; M.sends.push(p); return { success: true, messageId: 'sg' + M.sends.length + '.f', providerKey: 'sendgrid' } }",
  "@/lib/storage/signed-doc-url": `export * from ${real("lib/storage/signed-doc-url.ts")}; export async function grantDoorLinksInText(_s, t){ return { ok: true, text: t } }`,
  "@/lib/security/secret-crypto": "export const encryptSecret = (x) => x; export const decryptSecret = (x) => x; export const isEncrypted = () => false",
  // THE ONE SEAM (Y1A's accessor): a proof installs the verdict getApprovedDeck would give; none installed → the real accessor.
  "@/lib/documents/presentation-deck": existsSync(join(ROOT, "lib/documents/presentation-deck.ts"))
    ? `export * from ${real("lib/documents/presentation-deck.ts")}; import * as R from ${real("lib/documents/presentation-deck.ts")}; export async function getApprovedDeck(i, d){ const M = globalThis.__Y1B; return M.approvedDeck ? M.approvedDeck(i) : R.getApprovedDeck(i, d) }`
    : "export async function getApprovedDeck(i){ return globalThis.__Y1B.approvedDeck ? globalThis.__Y1B.approvedDeck(i) : { ok: false, code: 'not_produced', reason: 'no accessor' } }",
  "@/lib/platform/site-url": `export function siteUrl(){ return ${JSON.stringify(ORIGIN)} }`,
  "@/lib/kernel/event-fanout": "export async function writePortalUpdate(){}",
  "@/lib/kernel/events": "export const KernelEvent = { PRESENTATION_SECTION_DELIVERED: 'presentation_section_delivered' }",
  "@/lib/video/avatar-render-orchestrator": "export async function resolveAvatarCompositeState(){ return { state: 'not_declared' } }",
  // COUNTED (wave 159 resume, G159-09): every lifecycle event a door records — `listing.appointment_set` starts the seller's prep.
  "@/lib/events/lifecycle-event-core": "export async function recordLifecycleEvent(_s, b, e){ const M = globalThis.__Y1B; (M.events ??= []).push({ brokerageId: b, ...e }); return { ok: true, deduped: false, event: { id: 'evt-' + M.events.length }, dispatched: true } }",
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
  "@/lib/video/cma-reel-orchestrator": "export const CMA_REEL_COMPOSITION_ID = 'CMAReel'; export async function enqueueCmaReelRender(i){ const M = globalThis.__Y1B; M.reelCalls.push(i); const id = 'reel-' + M.reelCalls.length; (M.mem.tables.remotion_composition_renders ??= []).push({ id, brokerage_id: i.brokerageId, composition_id: 'CMAReel', entity_type: i.entityType ?? null, entity_id: i.entityId ?? null, render_status: 'queued', output_url: null, input_props: {} }); return { ok: true, renderId: id } }",
  "@/lib/ai/generate": "export async function generateAIText(){ throw new Error('no model in the wave159-d guard') }",
  "@/lib/video/reel-brand": "export async function resolveReelBrand(){ return { primaryColor: '#1f3a5f', accentColor: '#c8a24a', brokerageName: 'Harbour & Co.', logoUrl: null } }",
  "@/lib/listing-presentation/marketing-system-resolver": "export async function resolveMarketingSystem(){ return { text: '', claims: [] } }",
  "@/lib/video/reel-voiceover": "export async function prepareReelVoiceover(){ return null }",
  "@/lib/video/video-metering": "export async function gateVideoCreation(){ return { allowed: false, reason: 'stub' } }; export async function meterVideoCreation(){}",
  // The BUYER slide renderer — counted; its section sequence stays the real one.
  "@/lib/buyer-consultation/consultation-render": existsSync(join(ROOT, "lib/buyer-consultation/consultation-render.ts"))
    ? `export * from ${real("lib/buyer-consultation/consultation-render.ts")}; export async function renderBuyerConsultationSlides(id){ globalThis.__Y1B.buyerRenders.push(id); return { rendered: 0, skipped: 0 } }`
    : "export const BUYER_SECTION_SEQUENCE = []; export async function renderBuyerConsultationSlides(){ return {} }",
}
// The drip's SECTION renders and narration are counted stubs; everything else section-render exports (the meeting reel producer,
// the premeeting market facts) is the REAL module.
const RELATIVE_STUBS: Record<string, string> = {
  "./section-render": `export * from ${real("lib/listing-presentation/section-render.ts")}; export async function renderSectionsForPresentation(id){ globalThis.__Y1B.sectionRenders.push(id); return { rendered: 0, skipped: 0, refused: 0, refusals: [] } }`,
  "./section-narration-orchestrator": "export async function narratePresentationSections(id){ globalThis.__Y1B.narrations.push(id); return { sections: 0, avatarNarrated: 0, voiceOnly: 0, onScreenOnly: 0, hasVoiceClone: false, hasAvatarSource: false, avatarSubmitted: 0, avatarSkipped: [], refusals: [] } }",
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

// ── TIME: from the run (the day's UTC midnight + 15h = 09:00 in the seller's zone in winter) ─────────────────────────────────
const ZONE = "America/Chicago"
const DAY0 = Math.floor(Date.now() / 86_400_000) * 86_400_000
const NOW = new Date(DAY0 + 15 * 3_600_000)
const at = (h: number) => new Date(NOW.getTime() + h * 3_600_000)
const iso = (h: number) => at(h).toISOString()
const T = (t: string): Row[] => (G.__Y1B.mem as MemClient).tables[t] ?? []
const rowsOf = (p: string) => T("presentation_sections").filter((s) => s.presentation_id === p).sort((a, b) => a.section_order - b.section_order)
const deliverAll = async () => ({ optionId: "deliver", channel: "email", format: null, waitHours: null, rationale: "the next part helps the seller now", evidence: ["history"], confidence: 0.9 })
const localHour = (ms: number) => Number(new Intl.DateTimeFormat("en-US", { timeZone: ZONE, hour: "numeric", hourCycle: "h23" }).format(new Date(ms)))
const localDay = (ms: number) => new Intl.DateTimeFormat("en-CA", { timeZone: ZONE, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(ms))

// ── THE APPROVED DECK FIXTURE: nine chapters, ~150 words each, every word carries a marker so a reader can tell where it came from ──
const DECK_KEYS = ["property_story", "cma_explanation", "local_market", "comparable_sales", "marketing_plan", "selling_process", "net_sheet", "agent_team", "next_steps"]
const chapterText = (marker: string) => Array.from({ length: 150 }, (_, i) => `${marker}${i}`).join(" ")
function deckAnswer(version: number, marker = "alpha", over: Row = {}): Row {
  return { ok: true, presentationId: P_LONG, appointmentId: E_LONG, audience: "seller_distribution", documentId: `doc-${version}`, version, sha256: `sha${version}`.padEnd(64, "0"), approvedAt: iso(-1), approvedBy: U_APPROVER, approvalBasis: "approved by the agent",
    sections: DECK_KEYS.map((key, i) => ({ key, title: `Chapter ${i + 1} ${key.replace(/_/g, " ")}`, order: i + 1, narrationSource: chapterText(`${marker}${key.slice(0, 2)}`) })), agentMeeting: null, ...over }
}
const refusal = (code: string, extra: Row = {}): Row => ({ ok: false, code, reason: `the deck is ${code}`, ...extra })
/** The seam's verdict: tenant-pinned like the real accessor; the proof sets which verdict applies. */
function installDeck(verdict: (i: Row) => Row) {
  G.__Y1B.approvedDeck = (i: Row) => (i.brokerageId !== B1 ? refusal("not_found") : verdict(i))
}

function world(): MemClient {
  const pres = (id: string, c: string, ev: string | null, apptH: number, over: Row = {}): Row => ({ id, brokerage_id: B1, contact_id: c, agent_id: A1, agent_user_id: U_AGENT, property_address: "742 Evergreen Ter, Pace FL", presentation_type: "listing", appointment_at: iso(apptH), appointment_id: ev, delivery_approved_at: iso(-1), cma_low_value: 500000, cma_mid_value: 525000, cma_high_value: 550000, cma_narrative: "Steady demand.", slide_deck: { slides: [{ title: "Your home", layout: "content" }] }, state: "FL", status: "ready", built_at: iso(-2), created_at: iso(-2), ...over })
  const ev = (id: string, c: string, apptH: number): Row => ({ id, brokerage_id: B1, status: "scheduled", timezone_name: ZONE, metadata: { lead_time_policy: { mode: "short_notice", full_programme_available: false, short_notice_acknowledged: true } }, entity_type: "contact", entity_id: c, agent_user_id: U_AGENT, start_at: iso(apptH) })
  return memSupabase({
    brokerages: [{ id: B1, name: "Harbour & Co." }, { id: B2, name: "Second Realty" }],
    users: [{ id: U_AGENT, brokerage_id: B1, user_type: "agent", first_name: "Dana", last_name: "Reyes", email: "dana@harbour.test" }],
    agents: [{ id: A1, user_id: U_AGENT, brokerage_id: B1 }],
    contacts: [C_LONG, C_SHORT, C_BUY, C_NEW, C_CAP].map((id, i) => ({ id, brokerage_id: B1, email: `seller${i + 1}@home.test`, email_opt_out: false, email_unsubscribed: false, opted_out_at: null, deleted_at: null, dnc_status: false, first_name: "Sam", last_name: "Seller" })),
    calendar_events: [ev(E_LONG, C_LONG, 245), ev(E_SHORT, C_SHORT, 77), ev(E_NEW, C_NEW, 245), ev(E_CAP, C_CAP, 245)],
    listings: [],
    listing_presentations: [
      pres(P_LONG, C_LONG, E_LONG, 245), pres(P_SHORT, C_SHORT, E_SHORT, 77), pres(P_NEW, C_NEW, E_NEW, 245), pres(P_CAP, C_CAP, E_CAP, 245),
      pres(P_BUY, C_BUY, null, 245, { presentation_type: "buyer_consultation", property_address: null, cma_low_value: null, cma_mid_value: null, cma_high_value: null }),
    ],
    seller_intakes: [],
    ai_video_projects: [
      { id: V_OK, brokerage_id: B1, agent_id: A1, status: "completed", video_url: "https://bucket.test/chapter-one.mp4", thumbnail_url: "https://bucket.test/chapter-one.jpg", compliance_status: "passed", approval_status: "approved", approved_at: iso(-5), completed_at: iso(-6), video_provider: "did", provider_voice_id: STOCK_VOICE_ID, provider_metadata: {}, script_content: "alpha script words", captions_enabled: true },
      { id: V_BROKEN, brokerage_id: B1, agent_id: A1, status: "completed", video_url: "https://bucket.test/not-a-file", thumbnail_url: null, compliance_status: "passed", approval_status: "approved", approved_at: iso(-5), completed_at: iso(-6), video_provider: "did", provider_voice_id: STOCK_VOICE_ID, provider_metadata: {}, script_content: "a clip nobody can play", captions_enabled: true },
    ],
    agent_voice_profiles: [], agent_voice_consents: [], remotion_composition_renders: [],
    cma_reports: [], cma_comparables: [], property_upgrades: [], valuation_requests: [], home_value_estimates: [],
    presentation_sections: [], marketing_agent_actions: [], tasks: [], notifications: [], messages: [], email_tracking: [], agent_action_ledger: [], brokerage_settings: [],
  }, { uuidIds: true })
}

async function main() {
  console.log(`wave159-y1b guard — ROOT=${ROOT}`)
  G.__Y1B.mem = world()
  const svc = () => G.__Y1B.service()
  const drip = await tryLoad("lib/listing-presentation/section-drip.ts")
  const gen = await tryLoad("lib/video/chapter-video-generator.ts")
  const pp = await tryLoad("lib/listing-presentation/presell-policy.ts")
  const SU = await tryLoad("lib/cma/seller-upgrades.ts")

  // ═══ N04 ═══════════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("N04 · chapters are derived from the exact APPROVED full deck; nothing renders before it")
  installDeck(() => deckAnswer(3))
  const plan = fn(drip, "planApprovedDeckChapters") ? await drive(() => drip.planApprovedDeckChapters(svc(), { presentationId: P_LONG, brokerageId: B1, now: NOW })) : { r: undefined, threw: "planApprovedDeckChapters does not exist" }
  const ch: Row[] = plan.r?.ok ? plan.r.chapters : []
  const covered = ch.flatMap((c) => c.deckSectionKeys as string[])
  check("N04 POSITIVE — every chapter is derived from the approved deck and carries its version, its hash and its idempotency key (presentation, appointment, version, chapter, covered sections)",
    plan.r?.ok === true && ch.length >= 4 && ch.every((c) => c.deckVersion === "3" && /^sha3/.test(c.deckSha256) && c.idempotencyKey.startsWith(`${P_LONG}:${E_LONG}:3:${c.index}/${c.of}:`) && /:[0-9a-f]{12}$/.test(c.idempotencyKey)) && new Set(ch.map((c) => c.idempotencyKey)).size === ch.length, plan.r ?? plan.threw)
  // Wave 159 round Y review (C2): the key's RULE is presentation : appointment : deck version : index/of : hash of the covered sections (it was appointment:version:index/of, which two sellers with no appointment shared); scripts/wave159-yrc-guard.ts proves the cross-seller property.
  const alienWords = ch.flatMap((c) => (c.narrationSource as string).split(/\s+/).filter((w) => /[a-z]/i.test(w) && !/^(chapter|\d+|property|story|cma|explanation|local|market|comparable|sales|marketing|plan|selling|process|net|sheet|agent|team|next|steps)\.?$/i.test(w) && !/^alpha[a-z]{2}\d+$/.test(w)))
  check("N04 POSITIVE — the chapters cover the nine deck chapters exactly once (each chapter's own parts in deck order) and speak ONLY the deck's own words, for minutes not seconds",
    covered.length === DECK_KEYS.length && new Set(covered).size === DECK_KEYS.length && DECK_KEYS.every((k) => covered.includes(k)) && alienWords.length === 0 && ch.every((c) => c.words >= 100 && c.estimatedSeconds >= 60), { alien: alienWords.slice(0, 8), covered, ch: ch.map((c) => [c.index, c.words, c.estimatedSeconds]) })
  const refusals = ["not_approved", "awaiting_approval", "incomplete", "not_produced", "unreadable", "ambiguous"]
  for (const code of refusals) {
    installDeck(() => refusal(code, code === "awaiting_approval" ? { awaitingVersion: 4, approvedVersion: 3 } : {}))
    const beforeVideos = T("ai_video_projects").length, beforeModel = (G.__Y1B.modelCalls ?? []).length
    const g = fn(gen, "generatePropertyChapterVideos") ? await drive(() => gen.generatePropertyChapterVideos({ brokerageId: B1, agentUserId: U_AGENT, contactId: C_LONG, presentationId: P_LONG, chapters: [{ title: "SMUGGLED", focus: "x", script: "SMUGGLED words" }] }, { client: svc() })) : { r: undefined, threw: "generatePropertyChapterVideos does not exist" }
    check(`N04 NEGATIVE (red at base) — a deck that is ${code} is HELD: no clip made, no row written, no model called, and the caller's own chapters change nothing`,
      g.r?.held === true && g.r.success === false && (g.r.videoIds ?? []).length === 0 && T("ai_video_projects").length === beforeVideos && (G.__Y1B.modelCalls ?? []).length === beforeModel && !JSON.stringify(g.r).includes("SMUGGLED"), g.r ?? g.threw)
  }
  installDeck(() => deckAnswer(3))
  const gNo = fn(gen, "generatePropertyChapterVideos") ? await drive(() => gen.generatePropertyChapterVideos({ brokerageId: B1, agentUserId: U_AGENT, contactId: C_LONG, chapters: [{ title: "SMUGGLED", script: "x" }] }, { client: svc() })) : { r: undefined, threw: "absent" }
  check("N04 NEGATIVE (red at base) — no presentation named means no approved deck: held", gNo.r?.held === true && (gNo.r.videoIds ?? []).length === 0, gNo.r ?? gNo.threw)
  const gOther = fn(gen, "generatePropertyChapterVideos") ? await drive(() => gen.generatePropertyChapterVideos({ brokerageId: B2, agentUserId: U_AGENT, contactId: C_LONG, presentationId: P_LONG, chapters: [] }, { client: svc() })) : { r: undefined, threw: "absent" }
  check("N04 NEGATIVE — another tenant's session cannot make chapters from this deck (tenant-pinned)", gOther.r?.held === true && (gOther.r.videoIds ?? []).length === 0, gOther.r ?? gOther.threw)
  const gAuth = fn(gen, "generatePropertyChapterVideos") ? await drive(() => gen.generatePropertyChapterVideos({ brokerageId: B1, agentUserId: U_AGENT, contactId: C_LONG, presentationId: P_LONG, chapters: [{ title: "SMUGGLED", script: "SMUGGLED words" }] }, { client: svc() })) : { r: undefined, threw: "absent" }
  check("N04 POSITIVE — with an approved deck the generator does not hold on the deck; the titles it works on are the deck's chapters, never the caller's",
    gAuth.r?.held !== true && !(gAuth.r?.chapterTitles ?? []).includes("SMUGGLED") && (gAuth.r?.chapterTitles ?? []).length >= 1, gAuth.r ?? gAuth.threw)

  // ═══ N05 ═══════════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("N05 · appointment >= 7 days: about one chapter every other day, one a day, before the meeting, in the window, truly playable")
  const apptLong = iso(245)
  const rw = fn(drip, "describeSectionRunway") ? drip.describeSectionRunway({ appointmentAt: apptLong, now: NOW, sections: drip.SECTION_SEQUENCE, timeZone: ZONE, sendWindow: null }) : null
  const rc: Row[] = rw?.chapters ?? []
  const days = rc.map((c) => c.daysBefore as number)
  check("N05 POSITIVE — a ten-day booking gets chapters on ALTERNATE appointment-local days counting down to the day before (…5, 3, 1), the whole deck covered, each on its own day",
    rw?.mode === "full" && rc.length >= 4 && days.slice(1).every((d, i) => days[i] - d === 2) && days[days.length - 1] === 1 && new Set(rc.map((c) => c.localDay)).size === rc.length && rw.scheduledKeys.length === drip.SECTION_SEQUENCE.length, { mode: rw?.mode, days })
  check("N05 POSITIVE — every chapter is at a lawful hour in the seller's zone (08:00-21:00), after now, and before the appointment with its buffer",
    rc.length > 0 && rc.every((c) => { const t = Date.parse(c.at); return localHour(t) >= 8 && localHour(t) < 21 && t > NOW.getTime() && t <= Date.parse(apptLong) - 12 * 3_600_000 }), rc.map((c) => c.at))
  const m = fn(drip, "materializePresentationSections") ? await drive(() => drip.materializePresentationSections(P_LONG, svc())) : { r: undefined, threw: "absent" }
  const sched = rowsOf(P_LONG).filter((r) => r.status === "scheduled")
  const gaps = sched.slice(1).map((r, i) => Date.parse(r.scheduled_for) - Date.parse(sched[i].scheduled_for))
  check("N05 POSITIVE (red at base: a seller with no intake answers had two parts held back) — the materialized plan, for a seller who answered nothing: chapter messages two days apart, the other sections carried INSIDE a chapter, every section reaches the seller",
    m.r?.ok === true && sched.length >= 4 && gaps.every((g) => g >= 2 * 86_400_000 - 3_600_000) && rowsOf(P_LONG).length === drip.SECTION_SEQUENCE.length && rowsOf(P_LONG).every((r) => r.status === "scheduled" || r.body?.plan?.state === "carried_in_chapter"), { ok: m.r?.ok, gaps, st: rowsOf(P_LONG).map((r) => [r.section_key, r.status, r.body?.plan?.state, r.scheduled_for]) })
  // Driven sends: force EVERY chapter due at once — the arbiter of the day must release one, never all.
  for (const r of sched) r.scheduled_for = iso(-2)
  G.__Y1B.sends = []
  const t1 = await drive(() => drip.deliverDueSections({ probeFetch: SIMULATED_PLAYBACK, now: NOW, decide: deliverAll }, svc()))
  const toLong = () => G.__Y1B.sends.filter((x: Row) => x.to === "seller1@home.test")
  check("N05 NEGATIVE (red at base) — every chapter due at the same moment: the seller still gets ONE message that day, the rest wait (counted), none lost", toLong().length === 1 && (t1.r?.heldDailyCap ?? 0) >= 1, { sends: toLong().length, tick: t1.r ?? t1.threw })
  const t1b = await drive(() => drip.deliverDueSections({ probeFetch: SIMULATED_PLAYBACK, now: NOW, decide: deliverAll }, svc()))
  check("N05 NEGATIVE — the same tick again sends nothing more (idempotent; a delivered chapter is never resent)", toLong().length === 1, { sends: toLong().length, tick: t1b.r ?? t1b.threw })
  const t2 = await drive(() => drip.deliverDueSections({ probeFetch: SIMULATED_PLAYBACK, now: at(24), decide: deliverAll }, svc()))
  check("N05 POSITIVE — the seller's NEXT day releases exactly the next chapter (one a day, in order, no duplicate)", toLong().length === 2 && new Set(toLong().map((x: Row) => x.metadata?.section_key)).size === 2, { sends: toLong().map((x: Row) => x.metadata?.section_key), tick: t2.r ?? t2.threw })
  // Quiet hours: a due chapter at 03:00 local is held and moved to the window's opening, never sent at night.
  const night = new Date(DAY0 + 24 * 3_600_000 * 5 + 9 * 3_600_000)
  const nextRow = rowsOf(P_LONG).find((r) => r.status === "scheduled")
  if (nextRow) nextRow.scheduled_for = new Date(night.getTime() - 3_600_000).toISOString()
  const before = toLong().length
  const tq = await drive(() => drip.deliverDueSections({ probeFetch: SIMULATED_PLAYBACK, now: night, decide: deliverAll }, svc()))
  check("N05 NEGATIVE (red at base) — a chapter due in the seller's night is held to the window's opening (counted), never sent", toLong().length === before && (tq.r?.heldQuietHours ?? 0) >= 1 && localHour(Date.parse(nextRow?.scheduled_for ?? "")) >= 8, { tick: tq.r ?? tq.threw, to: nextRow?.scheduled_for })
  // Playback is claimed only when the file proves it.
  const pCap = T("listing_presentations").find((p) => p.id === P_CAP)!
  void pCap
  const mc = await drive(() => drip.materializePresentationSections(P_CAP, svc()))
  const capRows = rowsOf(P_CAP).filter((r) => r.status === "scheduled")
  for (const r of capRows) r.scheduled_for = iso(-2)
  const lead = capRows[0]
  if (lead) lead.body = { ...lead.body, chapter_video: { ai_video_project_id: V_BROKEN, chapter_index: 0, chapter_title: "Chapter one" } }
  G.__Y1B.sends = []
  const tb = await drive(() => drip.deliverDueSections({ probeFetch: SIMULATED_PLAYBACK, now: NOW, decide: deliverAll }, svc()))
  const brokenMail = G.__Y1B.sends.find((x: Row) => x.to === "seller5@home.test")
  const brokenRec = rowsOf(P_CAP).find((r) => r.section_key === lead?.section_key)?.body?.email_delivery
  check("N05 NEGATIVE (red at base) — a clip whose file cannot be played is NOT linked and NOT claimed playable: the message goes without it and the receipt says verification failed",
    mc.r?.ok === true && !!brokenMail && !String(brokenMail.html).includes("not-a-file") && brokenRec?.verified_playable !== true && brokenRec?.playback?.verified === false, { rec: brokenRec, tick: tb.r ?? tb.threw })
  const mOk = rowsOf(P_NEW)
  void mOk
  const mn = await drive(() => drip.materializePresentationSections(P_NEW, svc()))
  const newRows = rowsOf(P_NEW).filter((r) => r.status === "scheduled")
  for (const r of newRows) r.scheduled_for = iso(-2)
  if (newRows[0]) newRows[0].body = { ...newRows[0].body, chapter_video: { ai_video_project_id: V_OK, chapter_index: 0, chapter_title: "Chapter one" } }
  G.__Y1B.sends = []
  const to = await drive(() => drip.deliverDueSections({ probeFetch: SIMULATED_PLAYBACK, now: NOW, decide: deliverAll }, svc()))
  const okMail = G.__Y1B.sends.find((x: Row) => x.to === "seller4@home.test")
  const okRec = rowsOf(P_NEW).find((r) => r.section_key === newRows[0]?.section_key)?.body?.email_delivery
  check("N05 POSITIVE — a clip whose file IS playable rides as a LINK (never inline), with a probed duration and a thumbnail check on the receipt",
    mn.r?.ok === true && !!okMail && okRec?.playback?.verified === true && okRec.playback.duration_seconds > 0 && okRec.playback.thumbnail_checked === true, { rec: okRec, tick: to.r ?? to.threw })

  // ═══ N06 ═══════════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("N06 · appointment < 7 days: the whole deck, in fewer and longer clips, one a day, never after the meeting")
  const apptShort = iso(77)
  const sw = drip.describeSectionRunway({ appointmentAt: apptShort, now: NOW, sections: drip.SECTION_SEQUENCE, timeZone: ZONE, sendWindow: null })
  const sc: Row[] = sw?.chapters ?? []
  check("N06 POSITIVE — a three-day booking is 'condensed': FEWER chapters than sections, every section still covered exactly once (none dropped), each on its own day, before the meeting",
    sw?.mode === "condensed" && sc.length >= 1 && sc.length < drip.SECTION_SEQUENCE.length && sc.flatMap((c) => c.covers as string[]).join() === drip.SECTION_SEQUENCE.map((s: Row) => s.key).join() && new Set(sc.map((c) => c.localDay)).size === sc.length && sc.every((c) => Date.parse(c.at) <= Date.parse(apptShort) - 12 * 3_600_000), { mode: sw?.mode, sc: sc.map((c) => [c.index, c.of, c.covers.length, c.at]), withheld: sw?.withheldKeys })
  const wordsPer = Object.fromEntries(drip.SECTION_SEQUENCE.map((s: Row) => [s.key, 150]))
  const longer = drip.describeSectionRunway({ appointmentAt: apptLong, now: NOW, sections: drip.SECTION_SEQUENCE, timeZone: ZONE, sendWindow: null, sectionWords: wordsPer })
  const shorter = drip.describeSectionRunway({ appointmentAt: apptShort, now: NOW, sections: drip.SECTION_SEQUENCE, timeZone: ZONE, sendWindow: null, sectionWords: wordsPer })
  const avg = (r: Row) => ((r.chapters ?? []) as Row[]).reduce((a, c) => a + (c.estimatedSeconds ?? 0), 0) / Math.max(1, (r.chapters ?? []).length)
  check("N06 POSITIVE — the short runway's clips are LONGER (more minutes each) than the long runway's, and each is minutes long", avg(shorter) > avg(longer) && avg(shorter) >= 120, { short: avg(shorter), long: avg(longer) })
  check("N06 NEGATIVE (red at base) — never a day invented: no chapter on a day that has already gone, none on the appointment day or after, never two on one day",
    sc.length >= 1 && sc.every((c) => Date.parse(c.at) >= NOW.getTime() && localDay(Date.parse(c.at)) < localDay(Date.parse(apptShort))) && new Set(sc.map((c) => c.localDay)).size === sc.length, sc.map((c) => c.at))
  const sp = drip.planPresentationSections({ presentationId: P_SHORT, brokerageId: B1, contactId: C_SHORT, appointmentAt: apptShort, now: NOW, timeZone: ZONE, shortNoticeAcknowledged: true })
  check("N06 NEGATIVE — the planned rows drop nothing: each section is a chapter message or carried inside one that names it, and at most one message a day",
    sp.every((r: Row) => r.status === "scheduled" || (r.body?.plan?.state === "carried_in_chapter" && sp.some((o: Row) => o.status === "scheduled" && (o.body?.plan?.chapter?.covers ?? []).includes(r.section_key)))) && new Set(sp.filter((r: Row) => r.status === "scheduled").map((r: Row) => localDay(Date.parse(r.scheduled_for)))).size === sp.filter((r: Row) => r.status === "scheduled").length, sp.map((r: Row) => [r.section_key, r.status]))
  const unack = drip.planPresentationSections({ presentationId: P_SHORT, brokerageId: B1, contactId: C_SHORT, appointmentAt: apptShort, now: NOW, timeZone: ZONE, shortNoticeAcknowledged: false })
  check("N06 NEGATIVE (holds at base too: the 158E acknowledgement rule) — before the agent acknowledges the short notice nothing goes and nothing is silently skipped: every row says it is waiting for the acknowledgement",
    unack.every((r: Row) => r.status === "pending" && r.body?.plan?.state === drip.AWAITING_SHORT_NOTICE_ACK), unack.map((r: Row) => [r.section_key, r.status, r.body?.plan?.state]))
  const pastPlan = drip.planPresentationSections({ presentationId: P_SHORT, brokerageId: B1, contactId: C_SHORT, appointmentAt: iso(-5), now: NOW, timeZone: ZONE, shortNoticeAcknowledged: true })
  check("N06 NEGATIVE (holds at base too) — a chapter is never scheduled for after the appointment: a passed appointment schedules nothing and says so", pastPlan.every((r: Row) => r.status !== "scheduled" && r.body?.plan?.state === "not_in_runway"), pastPlan.map((r: Row) => [r.section_key, r.status]))
  // The condensed series is told, with the on-demand full-presentation link, in the message itself.
  const mailShort = fn(drip, "composeSectionEmail") ? drip.composeSectionEmail({ agentName: "Dana Reyes", brokerageName: "Harbour & Co.", propertyAddress: "742 Evergreen Ter", sectionTitle: "Welcome", step: 1, totalSteps: 3, portalUrl: `${ORIGIN}/p`, reel: null, fullPresentationUrl: "https://player.test/full" }) : null
  check("N06 POSITIVE — a compressed message carries the on-demand link to the complete presentation", !!mailShort && JSON.stringify(mailShort).includes("https://player.test/full"), mailShort)

  // ═══ N03 (clip half) ═══════════════════════════════════════════════════════════════════════════════════════════════════════
  section("N03 (clip half) · a late seller answer makes a new deck version: unsent chapters follow it, a delivered chapter is never replaced or resent")
  const sellerRows = rowsOf(P_LONG)
  const sent = sellerRows.filter((r) => r.status === "delivered" || r.body?.email_delivery)
  const sentSnapshot = JSON.stringify(sent.map((r) => [r.id, r.status, r.delivered_at, r.body?.email_delivery, r.body?.chapter_video]))
  installDeck(() => deckAnswer(4, "beta"))
  const plan4 = await drive(() => drip.planApprovedDeckChapters(svc(), { presentationId: P_LONG, brokerageId: B1, now: at(24) }))
  const c4: Row[] = plan4.r?.ok ? plan4.r.chapters : []
  const sentIdx = new Set(sellerRows.filter((r) => r.status === "delivered" && r.body?.plan?.chapter?.lead_key === r.section_key).map((r) => r.body.plan.chapter.index as number))
  check("N03 POSITIVE — the new version (4) makes clips ONLY for chapters still to be sent, each carrying version 4's hash and a NEW idempotency key",
    plan4.r?.ok === true && c4.length >= 1 && sentIdx.size >= 1 && c4.every((c) => c.deckVersion === "4" && /^sha4/.test(c.deckSha256) && c.idempotencyKey.includes(":4:") && !sentIdx.has(c.index)) && c4.every((c) => (c.narrationSource as string).includes("beta")), { c4: c4.map((c) => [c.index, c.deckVersion]), sentIdx: [...sentIdx] })
  const rp = fn(drip, "replanOutstandingSections") ? await drive(() => drip.replanOutstandingSections(P_LONG, iso(24 * 11 + 5), svc(), { now: at(24) })) : { r: undefined, threw: "absent" }
  const afterSent = JSON.stringify(rowsOf(P_LONG).filter((r) => sent.some((s) => s.id === r.id)).map((r) => [r.id, r.status, r.delivered_at, r.body?.email_delivery, r.body?.chapter_video]))
  check("N03 NEGATIVE (a regression guard — also green at base, which already kept sent rows) — a re-plan after the new version leaves every delivered chapter byte-identical (receipt, clip, time): nothing replaced, nothing to resend", sent.length >= 1 && rp.r?.ok === true && sentSnapshot === afterSent, { rp: rp.r ?? rp.threw })
  // THE AGENT IS TOLD THE CHANGED PLAN (addendum §1D "record and notify the agent of the changed plan"): one in-app notice, of the
  // module's one notice type (§6), to the presentation's own agent in its own tenant, in plain words — and the same
  // re-plan asked again (an idempotent retry) tells nobody twice.
  const PLAN_CHANGED = "prelisting_presell_plan_changed" // the one spelling (lib/listing-presentation/section-drip.ts), pinned here
  const planNotices = () => T("notifications").filter((n) => n.entity_id === P_LONG && n.type === PLAN_CHANGED)
  const told = planNotices()
  check("N03 POSITIVE — the appointment moved, so the agent is told the changed plan once: the one notice type, their own user and tenant, plain words (no ids, no keys)",
    rp.r?.ok === true && told.length === 1 && told[0].user_id === U_AGENT && told[0].brokerage_id === B1
      && told[0].entity_type === "listing_presentation" && !/[0-9a-f]{8}-[0-9a-f]{4}|_/.test(`${told[0].title} ${told[0].body}`), told)
  const rpAgain = await drive(() => drip.replanOutstandingSections(P_LONG, iso(24 * 11 + 5), svc(), { now: at(24) }))
  check("N03 NEGATIVE — the same re-plan asked again changes nothing and tells the agent nothing a second time", rpAgain.r?.ok === true && planNotices().length === 1, { again: rpAgain.r ?? rpAgain.threw, notices: planNotices().length })
  const sends0 = G.__Y1B.sends.length
  for (const r of rowsOf(P_LONG)) if (r.status === "delivered") r.scheduled_for = iso(-1)
  await drive(() => drip.deliverDueSections({ probeFetch: SIMULATED_PLAYBACK, now: at(24 * 6), decide: deliverAll }, svc()))
  const resent = G.__Y1B.sends.slice(sends0).filter((x: Row) => x.to === "seller1@home.test" && sent.some((s) => s.section_key === x.metadata?.section_key && s.status === "delivered"))
  check("N03 NEGATIVE (a regression guard — green at base too) — no tick ever sends a delivered chapter again", sent.length >= 1 && resent.length === 0, resent.map((x: Row) => x.metadata?.section_key))
  // An unreleased clip recorded for another grouping is set aside by the re-plan (a clip rides only the chapter it was recorded for).
  const nextLead = rowsOf(P_LONG).find((r) => r.status === "scheduled" && r.body?.plan?.chapter?.lead_key === r.section_key)
  const stale = T("ai_video_projects").find((v) => v.id === V_OK)
  if (stale) stale.video_metadata = { plan_covers: ["not-this-chapter"] }
  if (nextLead) nextLead.body = { ...nextLead.body, chapter_video: { ai_video_project_id: V_OK, chapter_index: 0, chapter_title: "Chapter" } }
  const rp2 = await drive(() => drip.replanOutstandingSections(P_LONG, iso(24 * 11 + 5), svc(), { now: at(24 * 2) }))
  const nl = rowsOf(P_LONG).find((r) => r.id === nextLead?.id)
  check("N03 POSITIVE — an UNSENT chapter's clip recorded for a different grouping is set aside on the re-plan (kept on the row with the reason), so the seller never hears the wrong chapter",
    rp2.r?.ok === true && !!nextLead && !nl?.body?.chapter_video && !!nl?.body?.chapter_video_superseded, { rp: rp2.r ?? rp2.threw, body: nl?.body?.chapter_video_superseded })

  // ═══ THE THREE CROSS-LANE CHANGES FROM Y1A ═════════════════════════════════════════════════════════════════════════════════
  section("Y1A hand-over · buyer box refused at every door · narration only from the approved deck · a late intake answer re-lays the kit out")
  const planBox = fn(pp, "planPrelistingBoxKit") ? pp.planPrelistingBoxKit : null
  const policy = fn(pp, "defaultPresellPolicy") ? pp.defaultPresellPolicy() : (fn(pp, "loadPresellPolicy") ? null : null)
  const baseArgs = { brokerageId: B1, contactId: C_BUY, appointmentId: E_NEW, policy: policy ?? { mode: "box_kit" }, verifiedAddress: true, appointmentAt: iso(24 * 14), now: NOW }
  const buyerPlan = planBox ? await drive(() => planBox({ ...baseArgs, appointmentType: "buyer_consultation" })) : { r: undefined, threw: "planPrelistingBoxKit absent" }
  const sellerPlan = planBox ? await drive(() => planBox({ ...baseArgs, appointmentType: "listing_appointment" })) : { r: undefined, threw: "absent" }
  check("Y1A (1) NEGATIVE (red at base) — a buyer consultation is refused a box kit at the planner every door shares: digital only, with the plain reason",
    buyerPlan.r?.mode === "digital" && (buyerPlan.r.reasons ?? []).includes("buyer_consultation_no_box_kit"), buyerPlan.r ?? buyerPlan.threw)
  check("Y1A (1) POSITIVE-CONTROL (green at base: the finder is shown to see a normal seller call) — the same call for a seller's listing appointment is NOT refused for that reason (the finder is not blind)", !!sellerPlan.r && !(sellerPlan.r.reasons ?? []).includes("buyer_consultation_no_box_kit"), sellerPlan.r ?? sellerPlan.threw)
  const chainSrc = code("lib/workflow-orchestrator/chains/listing-appt-prep.ts")
  check("Y1A (2) the chain's box step hands the booking's appointment type to the planner and narrates from nothing but the approved deck",
    /appointmentType/.test(chainSrc) && /shipPrelistingBoxKit\(/.test(chainSrc) && !/narrationSource\s*=\s*[^;]*cma_narrative/.test(chainSrc) && /readApprovedDeck|getApprovedDeck|planApprovedDeckChapters|generatePropertyChapterVideos/.test(chainSrc), undefined)
  // (3) a late intake answer: the kit is laid out again for the booking's SELLER presentation (not the buyer's), never throws.
  const KIT_STUB = "export const MEETING_KIT_MANAGER = 'listing_concierge'; export async function reassembleKitAfterSellerIntake(_s, p){ const M = globalThis.__Y1B; (M.kitCalls ??= []).push(p); return { ok: true, presentationIds: [], refused: [] } }"
  G.__Y1B.mem.tables.seller_intakes = [{ id: u("6", 1), brokerage_id: B1, contact_id: C_NEW, calendar_event_id: E_NEW, listing_id: null, agent_user_id: U_AGENT, status: "requested", opened_door: "seller_self_booking", answers: {}, requests: [], deferred_at: null, seller_token_hash: "0".repeat(64) }]
  const kitReal = await tryLoad("lib/listing-presentation/meeting-kit.ts")
  const re = fn(kitReal, "reassembleKitAfterSellerIntake") ? kitReal.reassembleKitAfterSellerIntake : null
  void KIT_STUB
  G.__Y1B.mem.tables.listing_presentations.push({ ...T("listing_presentations").find((p) => p.id === P_NEW)!, id: u("f", 40), contact_id: C_NEW, appointment_id: E_NEW, presentation_type: "buyer_consultation" })
  const reSeller = re ? await drive(() => re(svc(), { brokerageId: B1, contactId: C_NEW, calendarEventId: E_NEW }, { now: NOW })) : { r: undefined, threw: "reassembleKitAfterSellerIntake absent" }
  const touched = [...(reSeller.r?.presentationIds ?? []), ...(reSeller.r?.refused ?? []).map((x: string) => x.split(":")[0])]
  check("Y1A (3) POSITIVE (red at base) — the booking's SELLER presentation is laid out again after a late answer; the booking's buyer-consultation presentation is skipped",
    reSeller.r?.ok === true && touched.includes(P_NEW) && !touched.includes(u("f", 40)), reSeller.r ?? reSeller.threw)
  const reNone = re ? await drive(() => re(svc(), { brokerageId: B2, contactId: C_NEW, calendarEventId: E_NEW }, { now: NOW })) : { r: undefined, threw: "absent" }
  check("Y1A (3) NEGATIVE — another tenant's session lays out nothing (tenant-pinned)", reNone.r?.ok === true && (reNone.r.presentationIds ?? []).length === 0 && (reNone.r.refused ?? []).length === 0, reNone.r ?? reNone.threw)
  const suSrc = code("lib/cma/seller-upgrades.ts")
  const afterSave = suSrc.indexOf("reassembleKitAfterSellerIntake")
  check("Y1A (3) the intake writer calls it only AFTER the answers are saved and counted, inside a try (a refused re-layout never un-saves the answers)", afterSave > suSrc.indexOf("up.data.length !== 1") && /try\s*\{[^}]*reassembleKitAfterSellerIntake/s.test(suSrc), undefined)
  void SU

  console.log(`\n${passed} passed, ${failed} failed`)
  if (failed) console.log("FAILED:\n  " + fails.join("\n  "))
  console.log(failed === 0 ? "WAVE159_Y1B_PASS" : "WAVE159_Y1B_FAIL")
  console.log("BLIND SPOTS:")
  console.log("  - SIMULATED: in-memory database; getApprovedDeck is a seam the proof controls (Y1A drives the real accessor); the email dispatch, model and")
  console.log("    renderers are counted stubs; playback is the probe over SIMULATED MP4 bytes. No clip is rendered, no provider called, nothing sent.")
  console.log("  - The calendar is proven in America/Chicago on a December-or-any-day basis; a DST edge inside the runway is not exercised here.")
  console.log("  - Every appointment-creation door is judged by the existing wave 159-d / 158-e guards; this guard drives the planner, the sender and the generator.")
  process.exit(failed === 0 ? 0 : 1)
}
main()
