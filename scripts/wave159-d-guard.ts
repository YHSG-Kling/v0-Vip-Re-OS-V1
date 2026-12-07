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
 * TIME: every date derives from the run (an hour-floored now). RED AT BASE: W159D_ROOT=<pre-wave tree>.
 */
import { existsSync, readFileSync, statSync } from "node:fs"
import { join } from "node:path"
import { pathToFileURL } from "node:url"
import { registerHooks } from "node:module"
import { stripComments, blankStrings } from "./strip-comments"
import { memSupabase, type MemClient, type Row } from "./in-memory-supabase"
import { mentionsFigure, figureFinderControl } from "./figure-absence"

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
  "@/lib/providers/dispatch": "export async function dispatchEmail(p){ const M = globalThis.__W159D; M.sends.push(p); return { success: true, messageId: 'sg' + M.sends.length + '.f', providerKey: 'sendgrid' } }",
  "@/lib/storage/signed-doc-url": `export * from ${real("lib/storage/signed-doc-url.ts")}; export async function grantDoorLinksInText(_s, t){ return { ok: true, text: t } }`,
  "@/lib/security/secret-crypto": "export const encryptSecret = (x) => x; export const decryptSecret = (x) => x; export const isEncrypted = () => false",
  "@/lib/platform/site-url": `export function siteUrl(){ return ${JSON.stringify(ORIGIN)} }`,
  "@/lib/kernel/event-fanout": "export async function writePortalUpdate(){}",
  "@/lib/kernel/events": "export const KernelEvent = { PRESENTATION_SECTION_DELIVERED: 'presentation_section_delivered' }",
  "@/lib/video/avatar-render-orchestrator": "export async function resolveAvatarCompositeState(){ return { state: 'not_declared' } }",
  "@/lib/events/lifecycle-event-core": "export async function recordLifecycleEvent(){ return { ok: true, deduped: false, event: null, dispatched: false } }",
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

// ── TIME: from the run ───────────────────────────────────────────────────────────────────────────────────────────────────
const NOW = new Date(Math.floor(Date.now() / 3_600_000) * 3_600_000)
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
  const ev = (id: string, c: string, over: Row = {}): Row => ({ id, brokerage_id: B1, status: "scheduled", metadata: { lead_time_policy: { mode: "standard", full_programme_available: true } }, entity_type: "contact", entity_id: c, agent_user_id: U_AGENT, start_at: iso(192), ...over })
  return memSupabase({
    brokerages: [{ id: B1, name: "Harbour & Co." }, { id: B2, name: "Second Realty" }],
    users: [{ id: U_AGENT, brokerage_id: B1, user_type: "agent", first_name: "Dana", last_name: "Reyes", email: "dana@harbour.test" }],
    agents: [{ id: A1, user_id: U_AGENT, brokerage_id: B1 }],
    contacts: [C_RICH, C_THIN, C_FIX, C_BUY, C_DUP, C_Q].map((id, i) => ({ id, brokerage_id: B1, email: `seller${i + 1}@home.test`, email_opt_out: false, email_unsubscribed: false, opted_out_at: null, deleted_at: null, dnc_status: false, first_name: "Sam", last_name: "Seller" })),
    calendar_events: [ev(E_RICH, C_RICH), ev(E_THIN, C_THIN), ev(E_FIX, C_FIX), ev(E_DUP, C_DUP), ev(E_Q, C_Q)],
    listings: [],
    listing_presentations: [
      pres(P_RICH, C_RICH, E_RICH, 192), pres(P_THIN, C_THIN, E_THIN, 192), pres(P_FIX, C_FIX, E_FIX, 192),
      pres(P_BUY, C_BUY, null, 192, { presentation_type: "buyer_consultation", property_address: null, cma_low_value: null, cma_mid_value: null, cma_high_value: null }),
      pres(P_DUP1, C_DUP, E_DUP, 192), pres(P_DUP2, C_DUP, E_DUP, 192), pres(P_Q, C_Q, E_Q, 192), pres(P_MIS, C_RICH, null, 192),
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
    check("T36 NEGATIVE (red at base) — a seller we know nothing about: the series goes SHORTER (five parts scheduled) and the rest are HELD, saying what is missing — never padded",
      thin.filter((s) => s.status === "scheduled").length === 5 && held.length === 2 && held.every((s) => s.status === "pending" && Array.isArray(s.body.plan.missing) && s.body.plan.missing.length > 0) && mThin.r?.creativity?.verdict === "shorter", { statuses: thin.map((s) => [s.section_key, s.status, s.body?.plan?.state]), r: mThin.r ?? mThin.threw })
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
    const tb = await drive(() => drip.deliverDueSections({ now: NOW, decide: deliverAll }, svc()))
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
    const t1 = await drive(() => drip.deliverDueSections({ now: NOW, decide: deliverAll }, svc()))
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
    check("T39 POSITIVE — the full timed drip: seven parts, strictly in order, ≥ 12h apart, the last before the meeting's buffer", full.length === 7 && full.slice(1).every((t, i) => i === 0 || t - full[i] >= 12 * 3_600_000 - 1) && full.every((t) => t <= at(192 - 12).getTime()), rowsOf(P_RICH).map((s) => s.scheduled_for))
    // The LAST part: everything else already went → terminal outcome.
    for (const s of rowsOf(P_RICH).slice(1, 6)) { s.status = "delivered"; s.delivered_at = iso(-2) }
    const last = rowsOf(P_RICH)[6]; last.scheduled_for = iso(-1)
    G.__W159D.sends = []
    await drive(() => drip.deliverDueSections({ now: NOW, decide: deliverAll }, svc()))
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
    await drive(() => drip.deliverDueSections({ now: NOW, decide: deliverAll }, svc()))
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
    const tf = await drive(() => drip.deliverDueSections({ now: NOW, decide: deliverAll }, svc()))
    const fixed = rowsOf(P_FIX)
    check("T34 NEGATIVE (red at base) — after the agent's correction, the stale part is NOT sent: it is rebuilt (new version, re-rendered) and the agent is told",
      corr.r?.ok === true && tf.r?.staleRebuilt >= 1 && !G.__W159D.sends.some((m: Row) => m.to === "seller3@home.test") && fixed.every((s) => s.status !== "delivered") && fixed[0].body?.packet?.version !== oldVer && fixed[0].body?.packet?.rebuilt_from === oldVer && G.__W159D.sectionRenders.includes(P_FIX) && T("notifications").some((n) => n.type === "prelisting_presell_rebuilt" && n.entity_id === P_FIX && n.user_id === U_AGENT),
      { r: tf.r ?? tf.threw, corr: corr.r, v: [oldVer, fixed[0].body?.packet] })
    check("T37 NEGATIVE (red at base) — the avatar clip recorded from the old snapshot is unlinked (kept on the row, said) — never silently dropped, never sent", !fixed[0].body?.chapter_video && fixed[0].body?.chapter_video_superseded?.ai_video_project_id === V_OK && /earlier version/.test(String(T("notifications").find((n) => n.entity_id === P_FIX)?.body)), fixed[0].body)
    check("T34 POSITIVE — the agent's correction is attributed (agent, door, when) and the seller's own answer survives on its history", fixIntake.answers.biggest_worry?.said_by === "agent" && fixIntake.answers.biggest_worry?.history?.[0]?.said_by === "seller", fixIntake.answers.biggest_worry)
    G.__W159D.sends = []
    await drive(() => drip.deliverDueSections({ now: NOW, decide: deliverAll }, svc()))
    const fixMail = G.__W159D.sends.find((m: Row) => m.to === "seller3@home.test")
    check("T37 POSITIVE — the next tick sends the rebuilt part from the CURRENT snapshot, without the old clip", !!fixMail && !String(fixMail.html).includes("meet-dana.mp4") && rowsOf(P_FIX)[0].body?.email_delivery?.packet_version === rowsOf(P_FIX)[0].body?.packet?.version, { sent: !!fixMail })

    // ═══ T36 — the held parts come back once the seller answers ══════════════════════════════════════════════════════
    if (SU && fn(drip, "rebuildStaleSections")) {
      T("seller_intakes").push(intake(u("6", 2), B1, C_THIN, RICH_ANSWERS))
      const rb = await drive(() => drip.rebuildStaleSections(P_THIN, svc(), { now: NOW }))
      const after = rowsOf(P_THIN)
      check("T36 POSITIVE — once the seller's answers carry three insights, the two held parts are RELEASED onto the remaining runway (scheduled before the meeting)",
        rb.r?.released === 2 && after.filter((s) => s.status === "scheduled").length === 7 && !after.some((s) => s.body?.plan?.state === "held_needs_seller_facts"), { rb: rb.r ?? rb.threw, st: after.map((s) => s.status) })
    } else check("T36 — the rebuild/release door exists (absent at base)", false)

    // ═══ T40 / T41 — cancellation and reschedule ═════════════════════════════════════════════════════════════════════
    section("T40 · T41 — cancellation suppresses every unsent part; a reschedule re-plans only what may go")
    // Fresh held set: a second thin presentation for the reschedule.
    const P_THIN2 = u("f", 9)
    T("listing_presentations").push({ ...T("listing_presentations").find((p) => p.id === P_THIN)!, id: P_THIN2, contact_id: u("c", 9), appointment_id: null, delivery_approved_at: null })
    T("contacts").push({ id: u("c", 9), brokerage_id: B1, email: "seller9@home.test", email_opt_out: false, email_unsubscribed: false, opted_out_at: null, deleted_at: null, dnc_status: false })
    await drive(() => drip.materializePresentationSections(P_THIN2, svc()))
    const rp = await drive(() => drip.replanOutstandingSections(P_THIN2, iso(24 * 12), svc(), { now: NOW }))
    const re = rowsOf(P_THIN2)
    check("T41 NEGATIVE (red at base) — a reschedule never schedules a part HELD for the seller's answers", re.filter((s) => s.body?.plan?.state === "held_needs_seller_facts").length === 2 && re.filter((s) => s.body?.plan?.state === "held_needs_seller_facts").every((s) => s.status === "pending"), { rp: rp.r, st: re.map((s) => [s.section_key, s.status, s.body?.plan?.state]) })
    check("T41 POSITIVE — the parts that may go are re-planned onto the NEW date (later than before, before the new meeting)", rp.r?.ok === true && rp.r.replanned === 5 && re.filter((s) => s.status === "scheduled").every((s) => new Date(s.scheduled_for).getTime() <= at(24 * 12 - 12).getTime()) && re.some((s) => s.status === "scheduled" && new Date(s.scheduled_for).getTime() > at(192 - 12).getTime()), rp.r)
    const wd = await drive(() => drip.withdrawOutstandingSections(P_THIN2, "appointment_cancelled", svc(), { now: NOW }))
    check("T40 NEGATIVE — a cancellation withdraws EVERY unsent part, the held ones too, with the reason; none stays scheduled", wd.r?.ok === true && rowsOf(P_THIN2).every((s) => s.status === "pending" && s.body?.plan?.state === "withdrawn_cancelled" && s.body?.plan?.reason === "appointment_cancelled"), wd.r)
    const delivered = rowsOf(P_RICH).filter((s) => s.status === "delivered").length
    const wd2 = await drive(() => drip.withdrawOutstandingSections(P_RICH, "appointment_cancelled", svc(), { now: NOW }))
    check("T40 POSITIVE — a part already SENT keeps its receipt (preserved, never rewritten)", wd2.r?.preserved >= delivered && rowsOf(P_RICH).filter((s) => s.status === "delivered").length === delivered, wd2.r)

    // ═══ one series per appointment ══════════════════════════════════════════════════════════════════════════════════
    section("PRE-SEND · one series per appointment (until the owner's unique key m1349 is applied, the sender enforces it)")
    await drive(() => drip.materializePresentationSections(P_DUP1, svc()))
    await drive(() => drip.materializePresentationSections(P_DUP2, svc()))
    for (const p of [P_DUP1, P_DUP2]) T("listing_presentations").find((x) => x.id === p)!.delivery_approved_at = iso(-1)
    rowsOf(P_DUP1)[0].status = "delivered"; rowsOf(P_DUP1)[0].delivered_at = iso(-3)
    for (const s of rowsOf(P_DUP2)) s.scheduled_for = s.section_order === 0 ? iso(-1) : iso(500)
    for (const s of rowsOf(P_DUP1)) if (s.status !== "delivered") s.scheduled_for = iso(500)
    G.__W159D.sends = []
    const td = await drive(() => drip.deliverDueSections({ now: NOW, decide: deliverAll }, svc()))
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

  console.log(`\n${passed} passed, ${failed} failed`)
  console.log(failed === 0 ? "WAVE159_D_PASS" : "WAVE159_D_FAIL")
  console.log("BLIND SPOTS:")
  console.log("  · SIMULATED: in-memory database (the drip's inner join emulated); the email, the section/buyer renderers, the narration and")
  console.log("    the CMA-reel enqueue are counted stubs. No video is rendered: 'playable' is the resolver's verdict on fixture URLs.")
  console.log("  · The booking chain's box-kit and missing-information wiring is read from stripped source, not driven end to end; the box")
  console.log("    kit is driven through presell-policy planPrelistingBoxKit with a fixture provider (no provider is contracted).")
  console.log("  · The leave-behind booklet's QR keeps the agent's public page (W157-48) — only the box kit and the emails open the packet.")
  console.log("  · The private meeting reel's playback door (/api/documents/open admitting personal-videos) is not exercised here.")
  console.log("  · The unique keys of m1349 are an OWNER SQL PACKET (not applied): the duplicate-series rule is the sender's read until then.")
  process.exit(failed === 0 ? 0 : 1)
}
main()
