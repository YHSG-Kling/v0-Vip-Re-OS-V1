#!/usr/bin/env tsx
import "./logo-fetch-stub" // FIXTURE MOVED (OI-W160-13): the fixture logo stands for a readable image object in our bucket (sandbox storage, nothing fetched)
/**
 * scripts/wave157-m3-guard.ts — wave 157, lane 157M.3. THE SEVEN-DAY PRE-LISTING PRESELL: THE SEND AND RELEASE SIDE, DRIVEN.
 *
 * The survivor is the EXISTING `listing.appointment_set` funnel: the section drip (lib/listing-presentation/section-drip.ts
 * deliverDueSections — the one sender, through dispatchEmail), the release gate (prelisting-delivery.ts), the chain's postal-kit
 * step (lib/workflow-orchestrator/chains/listing-appt-prep.ts) and the agent's appointment desk (app/actions/listing-appointment-
 * copilot.ts). Every check imports the product module and drives it. SIMULATED: the database is scripts/in-memory-supabase.ts
 * (with the drip's one inner-join emulated below); dispatchEmail, the portal fan-out, the door-link grant, the Lob path and the
 * section renderers are COUNTED stubs installed with node:module registerHooks — no send, no provider, no charge.
 *
 * §A  RELEASE (F8 / W157-52) — the base programme is offered while a render is still rendering; an assigned task + notification
 *     appear and get louder as the first touch nears; an autonomous recorded mode releases with the policy on the receipt; a
 *     release nobody decides closes on the record (157R.2's expiry) and nothing is sent.
 * §B  SPACED SENDS + REELS (F3 / W157-46 / W157-53 / F7) — one email per touch on the plan's spacing through dispatchEmail with a
 *     sender receipt; a ready, released reel rides as a clickable thumbnail from the right agent/tenant; a pending, failed, script-
 *     only, wrong-agent or unapproved video is suppressed and the touch goes with an authorized alternate, said on the row and to
 *     the agent.
 * §C  CMA (W157-47) — the seller-facing CMA touch carries no price; the agent's private CMA row keeps its values.
 * §D  LIKENESS HOLD (F8) — the tenant's hold mode waits (bounded) for the approval; after approval the reel goes; never before.
 * §E  OPT-OUT / CANCEL / POSTAL (F6 / W157-50 send side, ruling 7) — zero new touches after the event, outstanding sections
 *     withdrawn with the reason; the postal kit needs the tenant's spend settings and a truthful arrival window.
 * §F  THE ARBITER (ruling 4/5) — a planning timeout or an outage keeps the due touch (fallback), never erases it; SKIP only on a
 *     real signal, recorded, and never re-planned.
 * §G  ENGAGEMENT + OUTCOME (ruling 6) — recorded facts at their confidence, the seller's questions quoted; the agent's recorded
 *     outcome transitions the journey and the arbiter proposes the follow-on with its basis; no timer.
 *
 * TIME: every date is derived FROM THE RUN (an hour-floored "now"); the drip is driven with the `now` it already takes.
 * RED AT BASE: W157M3_ROOT=<pre-wave tree> runs the same checks against the pre-wave tree.
 */
import { existsSync, readFileSync, statSync } from "node:fs"
import { join } from "node:path"
import { pathToFileURL } from "node:url"
import { registerHooks } from "node:module"
import { stripComments } from "./strip-comments"
import { memSupabase, type MemClient, type Row } from "./in-memory-supabase"
import { makeSimulatedPlaybackFetch } from "./simulated-playback-fetch"
// WAVE 159 (round Y, lane Y1B): the sender now PROBES the stored file before a video rides a touch (readVideoRendition). The
// probe reads SIMULATED files (scripts/simulated-playback-fetch.ts) — never the network; an address it was not told about is a 404.
const SIMULATED_PLAYBACK = makeSimulatedPlaybackFetch()

const ROOT = process.env.W157M3_ROOT || process.cwd()
// The platform's licensed STOCK voice, read from its one definition (lib/did/speech-route.ts NEUTRAL_STOCK_VOICE_ID). A likeness
// clip that records no voice or face id is refused at send by the twin grant (presell-policy readTwinGrantAtSend, DG-02 — proven in
// test:wave158-e). The clips below record the voice id a render records, so the grant is satisfied and each check here judges what
// it was written for, not the grant.
const STOCK_VOICE_ID = (() => { try { return /NEUTRAL_STOCK_VOICE_ID\s*=\s*"([^"]+)"/.exec(readFileSync(join(ROOT, "lib/did/speech-route.ts"), "utf8"))?.[1] ?? null } catch { return null } })()
// The portal link the drip composes needs the app origin (the drip refuses to email a link that resolves nowhere).
process.env.NEXT_PUBLIC_APP_URL = "https://app.test"
let passed = 0, failed = 0
const fails: string[] = []
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; console.log(`  ✓ ${name}`) } else { failed++; fails.push(name); console.log(`  ✗ ${name}${detail !== undefined ? `\n      ${JSON.stringify(detail)?.slice(0, 600)}` : ""}`) }
}
const section = (s: string) => console.log(`\n═══ ${s} ═══`)
const src = (f: string) => { const p = join(ROOT, f); return existsSync(p) ? stripComments(readFileSync(p, "utf8")) : "" }

// ── ids ──────────────────────────────────────────────────────────────────────────────────────────────────────────────────
const u = (p: string, n: number) => `${p}${String(n).padStart(7, "0")}-0000-4000-8000-000000000353`
const B1 = u("b", 1), B2 = u("b", 2), B3 = u("b", 3), B4 = u("b", 4)
const U_AGENT = u("a", 1), U_OTHER = u("a", 2), U_ADMIN = u("a", 3), U_B2ADMIN = u("a", 4), A1 = u("e", 1), A_OTHER = u("e", 2)
const C1 = u("c", 1), C2 = u("c", 2), C3 = u("c", 3), C4 = u("c", 4), C5 = u("c", 5)
const P1 = u("f", 1), P2 = u("f", 2), P3 = u("f", 3), P4 = u("f", 4), P5 = u("f", 5), P6 = u("f", 6), P7 = u("f", 7), P8 = u("f", 8), P9 = u("f", 9)
const CMA_A = u("4", 1), CMA_B = u("4", 2)
const E1 = u("d", 1), E5 = u("d", 5), E6 = u("d", 6), E_X = u("d", 9)
const V_OK = u("9", 1), V_WRONG = u("9", 2), V_LIKE = u("9", 3), V_SCRIPT = u("9", 4), V_LIKE2 = u("9", 5)
const R_PENDING = u("8", 1), R_CARD = u("8", 2), R_FAIL = u("8", 3)

// ── seams (installed BEFORE any product module loads) ─────────────────────────────────────────────────────────────────────
const G = globalThis as any
G.__M3 = { mem: null as MemClient | null, sends: [] as Row[], portal: 0, kitSends: 0, clock: null as Date | null, failFor: new Set<string>(), noAddress: false, lapsed: new Set<string>(), deliveryRecords: [] as Row[], reelComps: [] as Row[] }
// THE DRIP'S ONE INNER JOIN, emulated: presentation_sections ⋈ listing_presentations!inner(...) with the not-null release filter.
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
      // PostgREST applies the inner join BEFORE the limit — so the emulation does too.
      if (p === "limit") return (n: number) => st.embed ? (st.limit = n, wrapB(t, st)) : wrapB(t.limit(n), st)
      if (p === "not") return (col: string, op: string, v: unknown) => col.startsWith("listing_presentations.") ? (st.notNull.push(col.slice("listing_presentations.".length)), wrapB(t, st)) : wrapB(t.not(col, op, v), st)
      const f = t[p]
      return typeof f === "function" ? (...a: any[]) => { const out = f.apply(t, a); return out === t ? wrapB(t, st) : out && typeof out.then === "function" && out !== t ? wrapB(out, st) : out } : f
    },
  })
  return new Proxy(mem, { get(t, p) { if (p === "from") return (tbl: string) => tbl === "presentation_sections" ? wrapB((t as any).from(tbl), { embed: false, notNull: [] }) : (t as any).from(tbl); return (t as any)[p] } }) as MemClient
}
G.__M3.service = () => joined(G.__M3.mem)

const BY_SPEC: Record<string, string> = {
  "server-only": "export {}",
  "@/lib/supabase/service": "export function createServiceClient(){ return globalThis.__M3.service() }",
  // THE ONE SEND DOOR, COUNTED (the real one is the suppression / consent / compliance gate; here every call is recorded).
  "@/lib/providers/dispatch": "export async function dispatchEmail(p){ const M = globalThis.__M3; M.sends.push({ ...p, at: M.clock ? M.clock.toISOString() : null }); if (M.failFor.has(p.to)) return { success: false, providerKey: 'sendgrid', error: 'provider refused (stub)' }; return { success: true, messageId: 'sg' + M.sends.length + '.filter0001', providerKey: 'sendgrid' } }",
  // The door-link grant, COUNTED (no secret in a proof); the module's other exports are the REAL ones (artifact-producer uses them).
  "@/lib/storage/signed-doc-url": `export * from ${JSON.stringify(pathToFileURL(join(ROOT, "lib/storage/signed-doc-url.ts")).href)}; export async function grantDoorLinksInText(_s, t, o){ (globalThis.__M3.grants ??= []).push(o && o.recipientContactId); return { ok: true, text: t } }`,
  "@/lib/security/secret-crypto": "export const encryptSecret = (x) => x; export const decryptSecret = (x) => x; export const isEncrypted = () => false",
  "@/lib/platform/site-url": "export function siteUrl(){ return 'https://app.test' }",
  "@/lib/kernel/event-fanout": "export async function writePortalUpdate(){ globalThis.__M3.portal++ }",
  "@/lib/kernel/events": "export const KernelEvent = { PRESENTATION_SECTION_DELIVERED: 'presentation_section_delivered' }",
  "@/lib/video/avatar-render-orchestrator": "export async function resolveAvatarCompositeState(){ return { state: 'not_declared' } }",
  // The chain's collaborators (only the postal-kit step is driven).
  "@/lib/events/lifecycle-event-core": "export async function recordLifecycleEvent(){ return { ok: true, deduped: false, event: null, dispatched: false } }",
  "@/lib/events/dispatcher-registry": "export function getRegisteredEventDispatcher(){ return async () => {} }",
  "@/lib/orchestrator/internal": "export async function orchestrateEvent(){}",
  "@/lib/workflow-orchestrator/engine": "export async function cancelRun(){ return { success: true } }",
  "@/lib/kernel/portal-value": "export async function pushPortalValueCard(){ return { pushed: false } }",
  "@/lib/ai-isa/property-lookup-rail": "export function splitOneLineAddress(){ return { street: '', city: null, state: null, zip: null } }",
  "@/lib/contacts/resolve-mailing-address": "export async function resolveMailingAddressForContact(){ return globalThis.__M3.noAddress ? null : { street: '1 Main St', city: 'Austin', state: 'TX', zip: '78701', source: 'contact_verified' } }",
  "@/lib/direct-mail/piece-type": "export function routeMailFormat(){ return { ok: true, templates: { templateId: 'tmpl_stub' } } }",
  "@/lib/marketing/tracked-qr": "export async function mintTrackedQr(){ return null }",
  "@/lib/direct-mail/orchestrate-send": "export async function orchestrateRenderAndSend(){ globalThis.__M3.kitSends++; return { success: true, messageId: 'lob_stub', rendered: true } }",
  "@/lib/kernel/agent-identity-resolver": "export async function resolveUserIdToAgentRecord(){ return null }; export async function resolveAgentRecordToUserId(){ return null }",
  "@/lib/kernel/notification-engine": "export async function processKernelEvent(){ return {} }",
  "@/lib/kernel/write-sentinel": "export async function sentinelWrite(_s, q){ const r = await q; return !r.error }; export async function recordBestEffortLoss(){}",
  // THE ONE SEND ENTITLEMENT (the gate dispatchEmail asks), COUNTED: a brokerage in `lapsed` is refused.
  "@/lib/billing/billing-access": "export async function mayUseAndAfford(i){ return globalThis.__M3.lapsed.has(i.brokerageId) ? { allowed: false, reason: 'subscription_lapsed', plan: null, remainingBudget: null } : { allowed: true, reason: 'ok', plan: null, remainingBudget: null } }; export const BILLING_NOTICE_SOURCES = new Set()",
  // W157-35's recorder (lane 157D), COUNTED: the guard proves the drip calls it with the provider's receipt after an accepted send.
  // The REAL module, wrapped (its other exports pass through; meeting-kit imports them).
  "@/lib/documents/artifact-producer": existsSync(join(ROOT, "lib/documents/artifact-producer.ts"))
    ? `export * from ${JSON.stringify(pathToFileURL(join(ROOT, "lib/documents/artifact-producer.ts")).href)}; import * as R from ${JSON.stringify(pathToFileURL(join(ROOT, "lib/documents/artifact-producer.ts")).href)}; export async function recordArtifactDeliveriesInSentBody(s, i){ globalThis.__M3.deliveryRecords.push(i); return R.recordArtifactDeliveriesInSentBody(s, i) }`
    : "export async function recordArtifactDeliveriesInSentBody(_s, i){ globalThis.__M3.deliveryRecords.push(i); return { recorded: 0, skipped: [] } }",
  // The agent's brand voice (the one seller-facing source reads it).
  "@/lib/kernel/brand-voice": "export async function loadSenderVoiceBrief(){ return { version: 'v1', tagline: 'Calm plans, clear numbers.' } }",
  // THE SETTINGS DOORS (app/actions/command-center.ts) — the session is the guard's chosen user; the approve executors it also
  // imports are not under test here.
  "@/lib/supabase/server": "export async function createClient(){ const M = globalThis.__M3; return { auth: { getUser: async () => ({ data: { user: M.sessionUser ? { id: M.sessionUser } : null }, error: null }) }, from: (t) => M.service().from(t) } }",
  "next/cache": "export function revalidatePath(){}; export function revalidateTag(){}",
  "@/lib/agents/marketing-agent-actions": "export async function executeAction(){ return { status: 'skipped' } }",
  "@/lib/agents/asset-manager-actions": "export async function executeAssetManagerAction(){ return { status: 'skipped' } }",
  "@/lib/ads/ad-manager": "export async function executeAdManagerAction(){ return { status: 'skipped' } }",
  // (+ CONTENT_PIECE_QUEUES — wave 159 round QZ pass 11, lane YF: the door now imports the set of marketing-piece queues it decides
  // by the one approver rule; an empty set here keeps every queue off that branch, as nothing under test reaches it.)
  "@/lib/kernel/approval-sources": "export async function approveContentSource(){ return { ok: false } }; export async function rejectContentSource(){ return { ok: false } }; export const CONTENT_PIECE_QUEUES = new Set()",
  // The CMA reel's enqueue, CAPTURED: which comparables would be burned into the seller's reel.
  "@/lib/video/cma-reel-orchestrator": "export const CMA_REEL_COMPOSITION_ID = 'CMAReel'; export async function enqueueCmaReelRender(i){ globalThis.__M3.reelComps.push(...(i.comparables || [])); return { ok: false, error: 'stub' } }",
}
const RELATIVE_STUBS: Record<string, string> = {
  "./section-render": "export async function renderSectionsForPresentation(){ return { rendered: 0, skipped: 0, refused: 0, refusals: [] } }",
  "./section-narration-orchestrator": "export async function narratePresentationSections(){ return { sections: 0, avatarNarrated: 0, voiceOnly: 0, onScreenOnly: 0, hasVoiceClone: false, hasAvatarSource: false, avatarSubmitted: 0, avatarSkipped: [], refusals: [] } }",
}
const dataUrl = (code: string) => `data:text/javascript,${encodeURIComponent(code)}`
function aliasPath(rel: string): string | null {
  for (const c of [rel, `${rel}.ts`, `${rel}.tsx`, `${rel}/index.ts`]) { const p = join(ROOT, c); if (existsSync(p) && !statSync(p).isDirectory()) return p }
  return null
}
registerHooks({
  resolve(spec: string, ctx: any, next: any) {
    if (BY_SPEC[spec] !== undefined) return { url: dataUrl(BY_SPEC[spec]), shortCircuit: true }
    if (RELATIVE_STUBS[spec] !== undefined && String(ctx?.parentURL ?? "").includes("section-drip")) return { url: dataUrl(RELATIVE_STUBS[spec]), shortCircuit: true }
    const aliased = spec.startsWith("@/") ? aliasPath(spec.slice(2)) : null
    return aliased ? { url: pathToFileURL(aliased).href, shortCircuit: true } : next(spec, ctx)
  },
})
const load = async (p: string): Promise<any> => { if (!existsSync(join(ROOT, p))) throw new Error(`${p} does not exist in ${ROOT}`); return import(pathToFileURL(join(ROOT, p)).href) }
const tryLoad = async (p: string): Promise<any> => { try { return await load(p) } catch (e) { console.log(`  · ${p} not loadable here (${(e as Error).message.slice(0, 120)})`); return null } }
// Typed `any` on purpose: a door loaded as `any` would infer X as `unknown` (the integrator's type-check hygiene ruling).
const quiet = async (fn: () => Promise<any>): Promise<any> => {
  const w = console.warn, e = console.error, l = console.log
  console.warn = () => {}; console.error = () => {}; console.log = () => {}
  try { return await fn() } finally { console.warn = w; console.error = e; console.log = l }
}
async function drive(fn: () => Promise<any>): Promise<{ r: any; threw: string | null }> {
  try { return { r: await quiet(fn), threw: null } } catch (e) { return { r: undefined, threw: (e as Error)?.message ?? String(e) } }
}

// ── TIME: dated FROM THE RUN ─────────────────────────────────────────────────────────────────────────────────────────────
const NOW = new Date(Math.floor(Date.now() / 3_600_000) * 3_600_000)
const at = (h: number) => new Date(NOW.getTime() + h * 3_600_000)
const iso = (h: number) => at(h).toISOString()
// WAVE 159 (round Y, lane Y1B — G159-N05, owner 2026-12-09: "one chapter about every other day"). This guard drives the SENDER
// touch by touch: seven touches, each carrying a different video situation. An eight-day booking now gets about four chapter
// messages (the rest ride inside them), so the bookings here are FIFTEEN days out — the real planner then gives seven chapters
// of one section each, on alternate days, and every per-touch assertion below still meets the touch it was written for.
// (The eight-day cadence itself is asserted in scripts/wave157-m1-guard.ts F1 and scripts/wave158-e-guard.ts T09.)
const APPT_H = 15 * 24
const T = (t: string): Row[] => (G.__M3.mem as MemClient).tables[t] ?? []
const deliverAll = async () => ({ optionId: "deliver", channel: "email", format: null, waitHours: null, rationale: "the next part of the plan helps the seller now", evidence: ["history", "journey"], confidence: 0.9 })

function world(): MemClient {
  const pres = (id: string, b: string, c: string, ev: string | null, apptH: number, over: Row = {}): Row => ({ id, brokerage_id: b, contact_id: c, agent_id: b === B1 ? A1 : null, agent_user_id: U_AGENT, property_address: "742 Evergreen Ter, Austin TX", presentation_type: "listing", appointment_at: iso(apptH), appointment_id: ev, delivery_approved_at: null, delivery_approved_by: null, cma_low_value: 500000, cma_mid_value: 525000, cma_high_value: 550000, cma_narrative: "Low inventory and steady demand.", slide_deck: { slides: [] }, state: "TX", status: "ready", ...over })
  return memSupabase({
    brokerages: [{ id: B1, name: "Harbour & Co.", logo_url: "https://cdn.example.test/logo.png" /* FIXTURE MOVED (OI-W160-13) */ }, { id: B2, name: "Second Realty", logo_url: "https://cdn.example.test/logo.png" /* FIXTURE MOVED (OI-W160-13) */ }, { id: B3, name: "Third Realty", logo_url: "https://cdn.example.test/logo.png" /* FIXTURE MOVED (OI-W160-13) */ }, { id: B4, name: "Fourth Realty", logo_url: "https://cdn.example.test/logo.png" /* FIXTURE MOVED (OI-W160-13) */ }],
    brokerage_settings: [
      { brokerage_id: B2, settings: { prelisting_presell: { base_programme: "autonomous" } } },
      { brokerage_id: B3, settings: { prelisting_presell: { unapproved_artifact: "hold_touch" } } },
    ],
    users: [
      { id: U_AGENT, brokerage_id: B1, user_type: "agent", first_name: "Dana", last_name: "Reyes", email: "dana@harbour.test" },
      { id: U_OTHER, brokerage_id: B1, user_type: "agent", first_name: "Other", last_name: "Agent", email: "other@harbour.test" },
      { id: U_ADMIN, brokerage_id: B1, user_type: "broker_owner", first_name: "Bea", last_name: "Broker", email: "bea@harbour.test" },
      { id: U_B2ADMIN, brokerage_id: B2, user_type: "admin", first_name: "Ola", last_name: "Other", email: "ola@second.test" },
      { id: "a9000000-0000-4000-8000-0000000000b3", brokerage_id: B3, user_type: "broker", first_name: "Bo", last_name: "Third", email: "bo@third.test" }, // TR2c: B3's presentation has no agent — its broker holds the task
    ],
    agents: [{ id: "a9000000-0000-4000-8000-0000000000ad", user_id: U_ADMIN, brokerage_id: B1 }, /* TR2c: the broker can hold a task */ { id: "a9000000-0000-4000-8000-0000000000be", user_id: "a9000000-0000-4000-8000-0000000000b3", brokerage_id: B3 }, { id: A1, user_id: U_AGENT, brokerage_id: B1 }, { id: A_OTHER, user_id: U_OTHER, brokerage_id: B1 }],
    contacts: [C1, C2, C3, C4, C5].map((id, i) => ({ id, brokerage_id: i === 2 ? B2 : i === 3 ? B3 : i === 4 ? B4 : B1, email: `seller${i + 1}@home.test`, email_opt_out: false, email_unsubscribed: false, opted_out_at: null, deleted_at: null, dnc_status: false, first_name: "Sam", last_name: "Seller" })),
    calendar_events: [E1, E5, E6].map((id) => ({ id, brokerage_id: B1, status: "scheduled", metadata: {}, entity_type: "contact", entity_id: C1, agent_user_id: U_AGENT, start_at: iso(APPT_H) })),
    listing_presentations: [
      pres(P1, B1, C1, E1, APPT_H), pres(P2, B2, C3, null, APPT_H), pres(P3, B1, C1, null, -2),
      pres(P4, B3, C4, null, APPT_H, { agent_id: null }), pres(P5, B1, C2, E5, APPT_H), pres(P6, B1, C1, E6, APPT_H), pres(P7, B1, C1, null, APPT_H), pres(P8, B4, C5, null, APPT_H, { agent_id: null }),
    ],
    ai_video_projects: [
      { id: V_OK, brokerage_id: B1, agent_id: A1, status: "completed", video_url: "https://bucket.test/intro-reel.mp4", thumbnail_url: "https://bucket.test/intro-reel.jpg", compliance_status: "passed", approval_status: "approved", video_provider: "did", provider_voice_id: STOCK_VOICE_ID, provider_metadata: {} },
      { id: V_WRONG, brokerage_id: B1, agent_id: A_OTHER, status: "completed", video_url: "https://bucket.test/OTHER-AGENT.mp4", thumbnail_url: null, compliance_status: "passed", approval_status: "approved", video_provider: "did", provider_voice_id: STOCK_VOICE_ID, provider_metadata: {} },
      { id: V_LIKE, brokerage_id: B1, agent_id: A1, status: "completed", video_url: "https://bucket.test/UNAPPROVED-likeness.mp4", thumbnail_url: null, compliance_status: "passed", approval_status: "draft", video_provider: "did", provider_voice_id: STOCK_VOICE_ID, provider_metadata: {} },
      { id: V_SCRIPT, brokerage_id: B1, agent_id: A1, status: "script_ready", video_url: null, thumbnail_url: null, compliance_status: "not_evaluated", approval_status: "draft", video_provider: "did", provider_voice_id: STOCK_VOICE_ID, provider_metadata: {} },
      { id: V_LIKE2, brokerage_id: B3, agent_id: null, status: "completed", video_url: "https://bucket.test/held-likeness.mp4", thumbnail_url: "https://bucket.test/held-likeness.jpg", compliance_status: "passed", approval_status: "draft", video_provider: "did", provider_voice_id: STOCK_VOICE_ID, provider_metadata: {} },
    ],
    remotion_composition_renders: [
      { id: R_PENDING, brokerage_id: B1, agent_user_id: U_AGENT, render_status: "rendering", output_url: null, thumbnail_url: null, used_did_avatar: false, used_voiceover: false, input_props: {} },
      { id: R_CARD, brokerage_id: B1, agent_user_id: U_AGENT, render_status: "succeeded", output_url: "https://bucket.test/branded-card.mp4", thumbnail_url: "https://bucket.test/branded-card.jpg", used_did_avatar: false, used_voiceover: false, input_props: {} },
      { id: R_FAIL, brokerage_id: B1, agent_user_id: U_AGENT, render_status: "failed", output_url: null, thumbnail_url: null, used_did_avatar: false, used_voiceover: false, input_props: {} },
    ],
    presentation_sections: [], marketing_agent_actions: [], tasks: [], notifications: [], messages: [], email_tracking: [], agent_action_ledger: [],
    // WAVE 159 (lane 159D) — THE CREATIVITY GATE. Since wave 159 a seller earns the full seven-part series only when at least
    // three different, evidenced insights about THEM are on file (lib/cma/seller-upgrades.ts arbitrateSellerInsights); a seller
    // we know nothing about gets the shorter packet (five parts, two held for their answers — scripts/wave159-d-guard.ts T36).
    // This guard's scenario is the full series, so its sellers ANSWERED the intake. No assertion here changed.
    seller_intakes: ([[C1, B1], [C2, B1], [C3, B2], [C4, B3], [C5, B4]] as const).map(([c, b], i) => ({ id: `51000000-0000-4000-8000-00000000035${i}`, brokerage_id: b, contact_id: c, calendar_event_id: null, listing_id: null, agent_user_id: null, status: "partial", opened_door: "agent_calendar", requests: [], deferred_at: null,
      answers: Object.fromEntries(([["preferred_timing", "1-3_months"], ["biggest_worry", "Selling before we have found the next place"], ["home_story", "We rebuilt the back porch ourselves and the morning light fills the kitchen"]] as const).map(([k, v]) => [k, { value: v, said_by: "seller", said_by_user_id: null, door: "agent_calendar", at: iso(-24) }])) })),
    // Two tenants hold a CMA for the SAME contact id-shaped key; tenant B's is newer (an unpinned "latest" read picks it).
    cma_reports: [{ id: CMA_A, brokerage_id: B1, contact_id: C1, created_at: iso(-48) }, { id: CMA_B, brokerage_id: B2, contact_id: C1, created_at: iso(-1) }],
    cma_comparables: [
      { id: u("3", 1), cma_id: CMA_A, address: "11 Alpha St", status: "closed", sale_price: 410000, sale_date: iso(-900).slice(0, 10), days_on_market: 21, source_provider: "rentcast" },
      { id: u("3", 2), cma_id: CMA_A, address: "13 Alpha St", status: "closed", sale_price: 430000, sale_date: iso(-700).slice(0, 10), days_on_market: 17, source_provider: "rentcast" },
      { id: u("3", 3), cma_id: CMA_B, address: "99 Foreign Ave", status: "closed", sale_price: 990000, sale_date: iso(-300).slice(0, 10), days_on_market: 9, source_provider: "rentcast" },
    ],
  }, { uuidIds: true })
}

async function main() {
  console.log(`wave157-m3 guard — ROOT=${ROOT}`)
  G.__M3.mem = world()
  const drip = await load("lib/listing-presentation/section-drip.ts")
  const rel = await load("lib/listing-presentation/prelisting-delivery.ts")
  const policyMod = await tryLoad("lib/listing-presentation/presell-policy.ts")
  const engMod = await tryLoad("lib/listing-presentation/presell-engagement.ts")
  const outcomeMod = await tryLoad("lib/listing-presentation/meeting-outcome.ts")
  const guardMod = await load("lib/cma/customer-facing-guard.ts")
  const svc = () => G.__M3.service()

  // ── materialize every presentation's sections on the REAL planner (no render pass: the renderers are counted stubs) ──
  for (const p of [P1, P2, P3, P4, P5, P6, P7, P8]) await drive(() => drip.materializePresentationSections(p, svc()))
  const secs = (p: string) => T("presentation_sections").filter((s) => s.presentation_id === p).sort((a, b) => a.section_order - b.section_order)
  const sec = (p: string, k: string) => secs(p).find((s) => s.section_key === k)!
  check("[setup] the real planner wrote seven scheduled, price-withheld sections for the fifteen-day booking (seven alternate days → seven one-section chapters)", secs(P1).length === 7 && secs(P1).every((s) => s.status === "scheduled" && s.price_withheld === true), secs(P1).map((s) => s.status))
  // The videos each touch would carry (the chain's attach step and the renderer write these links in production).
  sec(P1, "intro").body = { ...sec(P1, "intro").body, chapter_video: { ai_video_project_id: V_OK, chapter_index: 0, chapter_title: "Meet Dana" } }
  sec(P1, "market").render_id = R_PENDING
  sec(P1, "credibility").body = { ...sec(P1, "credibility").body, chapter_video: { ai_video_project_id: V_WRONG, chapter_index: 1, chapter_title: "Why us" } }
  sec(P1, "marketing").body = { ...sec(P1, "marketing").body, chapter_video: { ai_video_project_id: V_LIKE, chapter_index: 2, chapter_title: "Marketing" } }
  sec(P1, "marketing").render_id = R_CARD
  sec(P1, "process").body = { ...sec(P1, "process").body, chapter_video: { ai_video_project_id: V_SCRIPT, chapter_index: 3, chapter_title: "Process" } }
  sec(P1, "cma").render_id = R_FAIL

  // ═══ §A — RELEASE ═════════════════════════════════════════════════════════════════════════════════════════════════════
  section("§A · RELEASE (F8 / W157-52) — offered while a render is pending, an assigned task that gets louder, autonomous mode, expiry")
  const firstDue = sec(P1, "intro").scheduled_for as string
  const hoursToFirst = (Date.parse(firstDue) - NOW.getTime()) / 3_600_000
  G.__M3.clock = NOW
  const held0 = await drive(() => drip.deliverDueSections({ probeFetch: SIMULATED_PLAYBACK, now: at(APPT_H + 8), decide: deliverAll }, svc()))
  check("F3 (negative) — before any release NOTHING reaches the seller, even with every touch due", G.__M3.sends.length === 0 && held0.r?.delivered === 0, held0.r ?? held0.threw)
  // FIXTURE MOVED (OI-W160-13) control: the same world with no logo on file — the agent's task says so first, nothing is released.
  const logoWorld = G.__M3.mem
  G.__M3.mem = world()
  T("brokerages").forEach((b) => { b.logo_url = null })
  await drive(() => drip.materializePresentationSections(P1, svc()))
  await drive(() => rel.proposePrelistingDeliveryWhenReady(P1, svc(), { now: NOW }))
  check("OI-W160-13 control — with no logo on file the release task reads 'Add your logo, then release …' and nothing is released",
    T("tasks").some((t) => /^Add your logo, then release/.test(String(t.title))) && !T("listing_presentations").find((p) => p.id === P1)?.delivery_approved_at, T("tasks"))
  G.__M3.mem = logoWorld
  const prop = await drive(() => rel.proposePrelistingDeliveryWhenReady(P1, svc(), { now: NOW }))
  check("W157-52 (positive; negative red at base) — a render still RENDERING does not block the base programme: the release is proposed now", prop.r?.proposed === true, prop.r ?? prop.threw)
  const act = T("marketing_agent_actions").find((a) => a.action_input?.presentation_id === P1)
  check("W157-52 — the proposal races the FIRST touch, not only the meeting (release_deadline_at = the first due touch)", act?.action_input?.release_deadline_at === firstDue, act?.action_input)
  const task0 = T("tasks").find((t) => (t.tags ?? []).includes(`presell_approval:programme_release:${P1}`))
  check("F8 (positive; absent at base) — a REAL assigned task appears: on the agent's board, due at the first touch, told by notification",
    !!task0 && task0.assigned_to_agent_id === A1 && task0.due_date === firstDue && task0.status === "pending" && T("notifications").some((n) => n.user_id === U_AGENT && n.type === "prelisting_presell_approval"), { task0, n: T("notifications").length })
  check("[control] with the first touch about " + Math.round(hoursToFirst) + "h away the task starts at its normal level (not urgent)", !!task0 && task0.priority === (hoursToFirst > 48 ? "medium" : "high") && !String(task0.title).startsWith("URGENT"), task0)
  const nBefore = T("notifications").length
  const esc = await drive(() => rel.proposePrelistingDeliveryWhenReady(P1, svc(), { now: new Date(Date.parse(firstDue) - 10 * 3_600_000) }))
  const task1 = T("tasks").find((t) => t.id === task0?.id)
  check("F8 / W157-52 — escalation is driven by the TIME LEFT: 10h before the first touch the same task turns URGENT and the brokerage's approvers are told",
    esc.r?.escalation === "breached" && String(task1?.title).startsWith("URGENT") && task1?.priority === "high" && T("notifications").slice(nBefore).some((n) => n.user_id === U_ADMIN), { r: esc.r, task1 })
  check("F8 — still ONE task and ONE proposal (escalation is idempotent, never a second queue item)", T("tasks").filter((t) => (t.tags ?? []).includes(`presell_approval:programme_release:${P1}`)).length === 1 && T("marketing_agent_actions").filter((a) => a.action_input?.presentation_id === P1).length === 1)
  // A person releases it (the Command Center executor stamps exactly these columns — SIMULATED here).
  T("listing_presentations").find((p) => p.id === P1)!.delivery_approved_at = NOW.toISOString()
  T("listing_presentations").find((p) => p.id === P1)!.delivery_approved_by = U_ADMIN
  if (act) Object.assign(act, { status: "succeeded", approved_by: U_ADMIN })
  else T("marketing_agent_actions").push({ id: u("7", 1), brokerage_id: B1, action_type: "approve_prelisting_delivery", status: "succeeded", approved_by: U_ADMIN, action_input: { presentation_id: P1 } })

  const sw = await drive(() => rel.sweepPrelistingDeliveryGate({ limit: 50, now: NOW }, svc()))
  const p2 = T("listing_presentations").find((p) => p.id === P2)!
  const rc2 = T("marketing_agent_actions").find((a) => a.action_input?.presentation_id === P2)
  check("W157-52 (positive; absent at base) — the tenant's RECORDED autonomous mode releases its base programme, the policy named on the receipt (no person claimed)",
    !!p2.delivery_approved_at && p2.delivery_approved_by === null && rc2?.status === "succeeded" && rc2?.result?.released_by === "tenant_policy", { p2: p2.delivery_approved_at, rc2 })
  check("[control] the default tenant is NOT auto-released by the same sweep — its programme waited for a person", act?.approved_by === U_ADMIN && T("marketing_agent_actions").filter((a) => a.action_input?.presentation_id === P1).length === 1)
  // P3: an open proposal for a meeting that has already happened.
  T("marketing_agent_actions").push({ id: u("7", 3), brokerage_id: B1, action_type: "approve_prelisting_delivery", status: "proposed", proposed_at: iso(-200), action_input: { presentation_id: P3 } })
  const ex = await drive(() => rel.proposePrelistingDeliveryWhenReady(P3, svc(), { now: NOW }))
  const a3 = T("marketing_agent_actions").find((a) => a.id === u("7", 3))
  check("F8 (negative; absent at base) — a release nobody decided CLOSES ON THE RECORD when the meeting has passed (157R.2's expired_unreviewed), touches withdrawn",
    ex.r?.expired === true && a3?.status === "skipped" && a3?.result?.closure === "expired_unreviewed" && secs(P3).every((s) => s.status !== "scheduled"), { r: ex.r, a3 })
  check("W157-52 — sweep counts: one released by policy, none expired twice", sw.r?.released === 1, sw.r ?? sw.threw)

  // ═══ §B — SPACED SENDS + REELS ═══════════════════════════════════════════════════════════════════════════════════════
  section("§B · SPACED SENDS + REELS (F3 / W157-46 / W157-53 / F7) — one email per touch, the real resolver, authorized alternates")
  // Ahead of its touch: the unapproved likeness reel on 'marketing' gets its approval NOW (released presentation).
  const ahead = await drive(() => rel.sweepPrelistingDeliveryGate({ limit: 50, now: NOW }, svc()))
  const vLike = T("ai_video_projects").find((v) => v.id === V_LIKE)!
  check("F8 (positive; absent at base) — a finished likeness video nobody released is queued for approval WHEN IT IS READY (pending_review + assigned task racing its touch)",
    vLike.approval_status === "pending_review" && T("tasks").some((t) => (t.tags ?? []).includes(`presell_approval:likeness_release:${V_LIKE}`) && t.due_date === sec(P1, "marketing").scheduled_for), { ahead: ahead.r, status: vLike.approval_status })
  const order = secs(P1).map((s) => s.section_key)
  const tickAt = (k: string, plusMin = 1) => new Date(Date.parse(sec(P1, k).scheduled_for) + plusMin * 60_000)
  const sendsFor = (to: string) => G.__M3.sends.filter((s: Row) => s.to === to)
  const results: Record<string, any> = {}
  // The cron's cadence, modelled: a tick when each touch comes due, and one just past the bounded render wait (REEL_WAIT_HOURS).
  const p1SentAt = (k: string) => G.__M3.sends.filter((s: Row) => s.metadata?.presentation_id === P1 && s.metadata?.section_key === k).length
  for (const k of order) {
    const t = tickAt(k); G.__M3.clock = t
    results[k] = (await drive(() => drip.deliverDueSections({ probeFetch: SIMULATED_PLAYBACK, now: t, decide: deliverAll }, svc()))).r
    if (k === "market") {
      check("W157-46 (negative) — a touch whose only video is still RENDERING waits (bounded), it is not sent as 'delivered' with a missing video", sec(P1, "market").status === "scheduled" && p1SentAt("market") === 0, results.market)
    }
    const later = new Date(Date.parse(sec(P1, k).scheduled_for) + 3 * 3_600_000 + 60_000); G.__M3.clock = later
    results[`${k}2`] = (await drive(() => drip.deliverDueSections({ probeFetch: SIMULATED_PLAYBACK, now: later, decide: deliverAll }, svc()))).r
  }
  const mine = sendsFor("seller1@home.test")
  check("F3 / W157-46 (positive) — exactly ONE email per touch to the seller, through dispatchEmail, from THIS agent and THIS tenant", mine.length === 7 && mine.every((s: Row) => s.from === "dana@harbour.test" && s.brokerageId === B1 && s.systemSource === "prelisting_drip"), mine.map((s: Row) => [s.from, s.brokerageId]))
  const gapsOf = (ats: string[]) => { const t = ats.map((a) => Date.parse(a)).sort((a, b) => a - b); return t.slice(1).map((x, i) => (x - t[i]) / 3_600_000) }
  const spaced = (ats: string[]) => { const g = gapsOf(ats); return g.length === ats.length - 1 && g.every((h) => h >= 12) }
  const gaps = gapsOf(mine.map((s: Row) => s.at))
  check("F3 (positive) — the emails are SPACED on the plan (every gap ≥ 12h; the fifteen-day runway carries all seven, one every other day)", gaps.length === 6 && spaced(mine.map((s: Row) => s.at)), gaps.map((g: number) => Math.round(g)))
  check("[control] the spacing check is not blind — the same seven sends in ONE tick (the base planner's 'all due now') fail it", !spaced(mine.map(() => iso(1))))
  const sentRows = secs(P1)
  const html = (k: string) => String(mine.find((s: Row) => s.metadata?.section_key === k)?.html ?? "")
  check("W157-46 (positive) — the ready, approved chapter reel rides its touch as a CLICKABLE THUMBNAIL, recorded reel_sent with the sender receipt",
    html("intro").includes(`<a href="https://bucket.test/intro-reel.mp4"`) && html("intro").includes("intro-reel.jpg") && sentRows.find((s) => s.section_key === "intro")?.body?.email_delivery?.video?.state === "reel_sent" && !!sentRows.find((s) => s.section_key === "intro")?.body?.email_delivery?.message_id, sentRows.find((s) => s.section_key === "intro")?.body?.email_delivery)
  check("W157-46 (negative, red at base) — ANOTHER AGENT's reel is never sent (wrong agent → suppressed, alternate recorded)",
    !mine.some((s: Row) => String(s.html).includes("OTHER-AGENT")) && sentRows.find((s) => s.section_key === "credibility")?.body?.email_delivery?.video?.artifact_state === "wrong_attribution", sentRows.find((s) => s.section_key === "credibility")?.body?.email_delivery)
  check("F8 (negative, red at base) — the UNAPPROVED likeness is never sent; its touch went with the authorized branded card instead",
    !mine.some((s: Row) => String(s.html).includes("UNAPPROVED-likeness")) && html("marketing").includes("branded-card.mp4") && sentRows.find((s) => s.section_key === "marketing")?.body?.email_delivery?.video?.alternate === "branded_card", sentRows.find((s) => s.section_key === "marketing")?.body?.email_delivery)
  const noClaim = (k: string) => !html(k).includes("recorded a short video") && !/Watch the video|\.mp4/.test(html(k))
  check("W157-53 / F7 (negative) — a script-only video, a FAILED render and a never-configured touch make NO video claim and no fake link; recorded alternate_sent/text_only",
    ["process", "cma", "closing"].every((k) => noClaim(k) && sentRows.find((s) => s.section_key === k)?.body?.email_delivery?.video?.state === "alternate_sent" && sentRows.find((s) => s.section_key === k)?.body?.email_delivery?.video?.alternate === "text_only"),
    ["process", "cma", "closing"].map((k) => sentRows.find((s) => s.section_key === k)?.body?.email_delivery?.video))
  check("W157-53 — the stuck render's touch went after the bounded wait as text (state 'stuck'), never 'delivered with video'",
    p1SentAt("market") === 1 && sentRows.find((s) => s.section_key === "market")?.body?.email_delivery?.video?.artifact_state === "stuck" && noClaim("market"), results.market2)
  check("F7 (positive; absent at base) — the agent (the owner of each failed / suppressed artifact) is TOLD which alternate went, once per touch",
    T("notifications").filter((n) => n.type === "prelisting_presell_alternate" && n.user_id === U_AGENT && n.entity_id === P1).length === 6, T("notifications").filter((n) => n.type === "prelisting_presell_alternate" && n.entity_id === P1).map((n) => n.title))
  check("[control] the reel-carrying touch raised no alternate notice", !T("notifications").some((n) => n.type === "prelisting_presell_alternate" && n.entity_id === P1 && String(n.title).includes("Meet Your Listing Team")))
  check("W157-53 — the likeness approval closed on the record once its touch had gone with the alternate (never sent late)", T("tasks").some((t) => (t.tags ?? []).includes(`presell_approval:likeness_release:${V_LIKE}`) && t.status === "cancelled"))

  // F14 — the emailed MARKET touch states the same verified local facts in the same voice as the printed booklet (one source).
  const mkt = mine.find((s: Row) => s.metadata?.section_key === "market" && s.metadata?.presentation_id === P1)
  check("F14 (positive; absent at base) — the market email carries the ONE seller-facing source: this tenant's verified closed sales and the agent's tagline, price-free",
    /2 comparable homes near you closed/.test(String(mkt?.text)) && String(mkt?.text).includes("Calm plans, clear numbers.") && !guardMod.containsPriceAmount(String(mkt?.text).split(/\s+/).filter((w: string) => !w.startsWith("http")).join(" ")), String(mkt?.text).slice(0, 400))
  check("F14 (negative) — another tenant's CMA for the same contact key never reaches the email (its count / address are absent)", !/99 Foreign|3 comparable homes/.test(String(mkt?.text)))
  // W157-35 — the door that delivers records the delivery, with the provider's receipt, only after the provider accepted.
  const recs = G.__M3.deliveryRecords.filter((r: Row) => r.recipient === `contact:${C1}` && r.door === "email:section_drip" && /^sg\d+/.test(String(r.providerMessageId)))
  check("W157-35 (positive; absent at base) — each ACCEPTED section email asks the artifact recorder with its provider receipt, the contact and the door", recs.length >= 7 && recs.every((r: Row) => r.channel === "email" && r.actorUserId === null) && (G.__M3.grants ?? []).includes(C1), recs.length)
  // ═══ §C — CMA ═════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("§C · CMA (W157-47) — market education to the seller, the agent's complete CMA untouched")
  const p1row = T("listing_presentations").find((p) => p.id === P1)!
  check("W157-47 (negative) — the agent's private CMA row KEEPS its complete values after planning and sending (never overwritten by the price-withheld view)", p1row.cma_low_value === 500000 && p1row.cma_mid_value === 525000 && p1row.cma_high_value === 550000, p1row)
  const cmaHtml = html("cma") + String(mine.find((s: Row) => s.metadata?.section_key === "cma")?.text ?? "") + String(mine.find((s: Row) => s.metadata?.section_key === "cma")?.subject ?? "")
  check("W157-47 (positive) — the seller-facing CMA touch is market-level education with NO price (no currency amount anywhere in it)", cmaHtml.length > 0 && !guardMod.containsPriceAmount(cmaHtml.split(/\s+/).filter((w) => !w.startsWith("http")).join(" ")) && cmaHtml.includes("presented at our meeting"), cmaHtml.slice(0, 200))
  check("[control] the price detector is not blind ($525,000 is found) and the seller-safe copy WOULD null the values if it were ever written back", guardMod.containsPriceAmount("$525,000") && guardMod.buildSellerSafeCma({ ...p1row }).cma_mid_value == null)

  // ═══ §D — LIKENESS HOLD MODE ═════════════════════════════════════════════════════════════════════════════════════════
  section("§D · HOLD MODE (F8) — the tenant chose to hold a touch for its likeness approval: bounded, then the reel after approval")
  T("listing_presentations").find((p) => p.id === P4)!.delivery_approved_at = NOW.toISOString()
  const s4 = sec(P4, "intro"); s4.body = { ...s4.body, chapter_video: { ai_video_project_id: V_LIKE2, chapter_index: 0, chapter_title: "Hello" } }
  const t4 = new Date(Date.parse(s4.scheduled_for) + 60_000); G.__M3.clock = t4
  const h4 = (await drive(() => drip.deliverDueSections({ probeFetch: SIMULATED_PLAYBACK, now: t4, decide: deliverAll }, svc()))).r
  check("F8 (positive; absent at base) — HELD honestly: the touch waits for the approval (counted heldForApproval), nothing is sent, a person is assigned",
    h4?.heldForApproval === 1 && sendsFor("seller4@home.test").length === 0 && T("tasks").some((t) => (t.tags ?? []).includes(`presell_approval:likeness_release:${V_LIKE2}`) && t.status === "pending"), h4)
  T("ai_video_projects").find((v) => v.id === V_LIKE2)!.approval_status = "approved" // the existing approval door's write (approveMarketingAssetAction) — SIMULATED
  const t4b = new Date(t4.getTime() + 30 * 60_000); G.__M3.clock = t4b
  await drive(() => drip.deliverDueSections({ probeFetch: SIMULATED_PLAYBACK, now: t4b, decide: deliverAll }, svc()))
  check("F8 (positive) — once a person approved it, the likeness reel rides its touch", sendsFor("seller4@home.test").length === 1 && String(sendsFor("seller4@home.test")[0].html).includes("held-likeness.mp4"))
  if (policyMod) {
    const d = policyMod.decideTouchVideo({ primary: { state: "ready", releasable: false, reason: "unapproved", artifactState: "held_for_approval" }, brandedCardReady: false, policy: { ...policyMod.DEFAULT_PRESELL_POLICY, unapprovedArtifact: "hold_touch" }, now: at(10), dueAt: iso(0), appointmentAt: iso(192), waitHours: 3 })
    check("F8 (negative) — the hold is BOUNDED: past its wait the touch goes with the alternate, never waits out the runway", d.action === "send_alternate" && d.alternate === "text_only", d)
    const e72 = policyMod.escalateApproval(iso(0), iso(72), NOW), e30 = policyMod.escalateApproval(iso(0), iso(30), NOW), e10 = policyMod.escalateApproval(iso(0), iso(10), NOW), eGone = policyMod.escalateApproval(iso(-5), iso(-1), NOW)
    check("W157-52 — the escalation windows, each its own check: 72h left → normal; 30h → high; 10h → urgent; past → expired", e72.level === "ok" && e30.level === "due" && e30.priority === "high" && e10.urgent === true && eGone.expired === true, { e72, e30, e10, eGone })
  } else check("presell-policy exists (absent at base)", false)

  // ═══ §E — OPT-OUT / CANCEL / POSTAL ══════════════════════════════════════════════════════════════════════════════════
  section("§E · OPT-OUT / CANCEL / POSTAL (F6 / W157-50 send side, ruling 7)")
  for (const p of [P5, P6]) T("listing_presentations").find((x) => x.id === p)!.delivery_approved_at = NOW.toISOString()
  const t5 = new Date(Date.parse(sec(P5, "intro").scheduled_for) + 60_000); G.__M3.clock = t5
  await drive(() => drip.deliverDueSections({ probeFetch: SIMULATED_PLAYBACK, now: t5, decide: deliverAll }, svc()))
  check("[control] before the opt-out the seller's due touch DOES go (the stop is not blind)", sendsFor("seller2@home.test").length === 1)
  T("contacts").find((c) => c.id === C2)!.email_unsubscribed = true
  T("calendar_events").find((e) => e.id === E6)!.status = "cancelled"
  const portalBefore = G.__M3.portal, sendsBefore = G.__M3.sends.length
  const after = (await drive(() => drip.deliverDueSections({ probeFetch: SIMULATED_PLAYBACK, now: at(APPT_H + 8), decide: deliverAll }, svc()))).r
  const p5 = secs(P5), p6 = secs(P6)
  check("F6 (negative, red at base) — after the Contact OPTED OUT and after the appointment was CANCELLED the drip makes ZERO send attempts and ZERO portal posts",
    G.__M3.sends.slice(sendsBefore).every((s: Row) => s.to !== "seller2@home.test" && !(s.metadata?.presentation_id === P6)) && G.__M3.sends.slice(sendsBefore).filter((s: Row) => [P5, P6].includes(s.metadata?.presentation_id)).length === 0 && G.__M3.portal - portalBefore === G.__M3.sends.slice(sendsBefore).length, { after })
  check("F6 (positive; red at base) — the outstanding sections are WITHDRAWN with the reason, through the one withdraw (opt-out and cancellation alike); the sent receipt is kept",
    p5.filter((s) => s.status === "scheduled").length === 0 && p5.filter((s) => s.body?.plan?.state === "withdrawn_cancelled").every((s) => s.body.plan.reason === "contact_opted_out") && p5.filter((s) => s.status === "delivered").length === 1
    && p6.every((s) => s.status !== "scheduled") && p6.some((s) => s.body?.plan?.reason === "appointment_cancelled"), { p5: p5.map((s) => [s.status, s.body?.plan?.reason]), p6: p6.map((s) => s.body?.plan?.reason) })
  // The postal kit (ruling 7) — the chain's own step.
  const chain = await tryLoad("lib/workflow-orchestrator/chains/listing-appt-prep.ts")
  const kit = chain?.listingApptPrepChain?.steps?.find((s: any) => s.key === "send_pre_listing_kit")
  if (kit) {
    const kitCtx = (b: string, apptH: number) => ({ runId: "r", chainKey: "listing-appt-prep", brokerageId: b, contactId: b === B1 ? C1 : C3, agentUserId: U_AGENT, metadata: { appointment_id: b === B1 ? E1 : null, appointment_date: iso(apptH), property_data: { address: "742 Evergreen Ter", city: "Austin" } }, previousStepOutputs: {} })
    T("calendar_events").push({ id: E_X, brokerage_id: B2, status: "scheduled", metadata: {}, start_at: iso(240) })
    const k0 = await drive(() => kit.handler({ ...kitCtx(B2, 240), metadata: { ...kitCtx(B2, 240).metadata, appointment_id: E_X } }))
    check("rule 7 (negative, red at base) — a tenant with NO postal-kit spend settings gets NO provider call (the digital funnel is untouched)", G.__M3.kitSends === 0 && k0.r?.output?.skipped === true && String(k0.r?.output?.reason).startsWith("tenant_postal_kit"), k0.r ?? k0.threw)
    T("brokerage_settings").find((s) => s.brokerage_id === B2)!.settings.prelisting_presell.postal_kit = { enabled: true, max_usd_per_kit: 1 }
    const k1 = await drive(() => kit.handler({ ...kitCtx(B2, 240), metadata: { ...kitCtx(B2, 240).metadata, appointment_id: E_X } }))
    check("rule 7 (negative) — a per-kit ceiling below the pieces' cost buys nothing", G.__M3.kitSends === 0 && k1.r?.output?.reason === "tenant_postal_kit_ceiling_below_cost", k1.r ?? k1.threw)
    T("brokerage_settings").find((s) => s.brokerage_id === B2)!.settings.prelisting_presell.postal_kit = { enabled: true, max_usd_per_kit: 5 }
    const k6 = await drive(() => kit.handler({ ...kitCtx(B2, 6 * 24 + 6), metadata: { ...kitCtx(B2, 150).metadata, appointment_id: E_X, appointment_date: iso(150) } }))
    check("rule 7 (negative) — a kit whose LATEST first-class arrival would not land a day before the meeting is not ordered; the estimate is reported", G.__M3.kitSends === 0 && k6.r?.output?.reason === "appointment_too_soon_for_mail" && !!k6.r?.output?.estimated_arrival?.latest, k6.r ?? k6.threw)
    G.__M3.noAddress = true
    const kn = await drive(() => kit.handler({ ...kitCtx(B2, 240), metadata: { ...kitCtx(B2, 240).metadata, appointment_id: E_X } }))
    G.__M3.noAddress = false
    check("rule 7 (negative) — no verified address → no postal order (the digital funnel still runs)", G.__M3.kitSends === 0 && kn.r?.output?.reason === "no_verified_mailing_address", kn.r ?? kn.threw)
    const k2 = await drive(() => kit.handler({ ...kitCtx(B2, 240), metadata: { ...kitCtx(B2, 240).metadata, appointment_id: E_X } }))
    check("rule 7 (positive) — rights + ceiling + address + realistic time → the kit is ordered, with a TRUTHFUL arrival ESTIMATE (an order, not a delivery)", G.__M3.kitSends === 2 && k2.r?.output?.kit_dispatched === true && /not a delivery confirmation/.test(String(k2.r?.output?.estimated_arrival?.basis)), k2.r ?? k2.threw)
  } else check("the chain's postal-kit step is loadable", false)

  // ═══ §F — THE ARBITER ═════════════════════════════════════════════════════════════════════════════════════════════════
  section("§F · THE ARBITER + THE PERSON — a timeout keeps the due touch; a reply or a takeover holds the next part for the agent; entitlement before the claim")
  const arb = await load("lib/ai-isa/followup-arbiter.ts")
  const s7 = sec(P7, "market")
  const base7 = { id: s7.id, brokerage_id: B1, contact_id: C1, section_order: 1, title: "Your Market Right Now", section_key: "market" }
  const started = Date.now()
  const hung = await drive(() => arb.arbitrateSectionDelivery(svc(), base7, { now: at(50), appointmentAt: iso(192), lastDeliveredAt: iso(-10), sectionCount: 7 }, { decide: () => new Promise(() => {}) }))
  const took = Date.now() - started
  check(`F7 / ruling 5 — a planning model that never answers is cut at its latency budget (${arb.ARBITER_LATENCY_BUDGET_MS?.planned ?? "?"} ms for the drip) and the DUE TOUCH STANDS (fallback deliver), never erased`, hung.r?.deliver === true && took < (arb.ARBITER_LATENCY_BUDGET_MS?.planned ?? 8000) + 1500, { r: hung.r, took })
  const outage = await drive(() => arb.arbitrateSectionDelivery(svc(), base7, { now: at(50), appointmentAt: iso(192), lastDeliveredAt: iso(-10), sectionCount: 7 }, { decide: async () => { throw new Error("provider down") } }))
  check("[control] an outage is the same fallback: the touch is delivered on plan", outage.r?.deliver === true, outage.r ?? outage.threw)
  // ── A PERSON'S REPLY / AN AGENT'S TAKEOVER (157J; owner rule 4) ──
  T("listing_presentations").find((p) => p.id === P7)!.delivery_approved_at = NOW.toISOString()
  for (const s of secs(P7)) if (s.section_key === "intro") Object.assign(s, { status: "delivered", delivered_at: new Date(Date.now() - 2 * 3_600_000).toISOString() })
  const t7 = new Date(Date.parse(s7.scheduled_for) + 60_000); G.__M3.clock = t7
  // The seller wrote back AFTER part 1 (dated relative to t7 so it is inside the thread's reply window).
  T("messages").push({ id: u("6", 1), brokerage_id: B1, contact_id: C1, direction: "inbound", sender_type: "contact", created_at: new Date(t7.getTime() - 60 * 60_000).toISOString(), body: "Thanks! When would photos happen? I'm curious." })
  const sendsB7 = G.__M3.sends.length, nB7 = T("notifications").filter((n) => n.type === "prelisting_presell_held_for_agent").length
  const r7 = (await drive(() => drip.deliverDueSections({ probeFetch: SIMULATED_PLAYBACK, now: t7, decide: deliverAll }, svc()))).r
  const p7Sent = () => G.__M3.sends.slice(sendsB7).filter((s: Row) => s.metadata?.presentation_id === P7).length
  check("rule 4 (negative; absent at base) — the seller REPLIED since the last part: the next automated part is NOT sent, it is HELD for the agent (pending, reason on the row — not consumed)",
    r7?.heldForAgent >= 1 && p7Sent() === 0 && sec(P7, "market").status === "pending" && sec(P7, "market").body?.delivery_decision?.state === "held_seller_replied", { r7, d: sec(P7, "market").body?.delivery_decision })
  const t7b = new Date(Date.parse(sec(P7, "credibility").scheduled_for) + 60_000)
  await drive(() => drip.deliverDueSections({ probeFetch: SIMULATED_PLAYBACK, now: new Date(Math.min(t7b.getTime(), t7.getTime() + 3_600_000)), decide: deliverAll }, svc()))
  check("rule 4 — the agent is told ONCE per reply (a second tick does not repeat the notice)", T("notifications").filter((n) => n.type === "prelisting_presell_held_for_agent").length - nB7 === 1, T("notifications").filter((n) => n.type === "prelisting_presell_held_for_agent").map((n) => n.title))
  const rs = await drive(() => drip.replanOutstandingSections(P7, iso(240), svc(), { now: t7 }))
  check("rule 4 — a reschedule does not slip a held part back onto the plan behind the agent's back", sec(P7, "market").status === "pending" && sec(P7, "market").body?.delivery_decision?.state === "held_seller_replied", rs.r ?? rs.threw)
  // DERIVED, not pinned (CLAUDE.md §2 — wave 159 ZD2): WHICH parts are held, and how many, depends on the chapter order — now chosen
  // from the seller's situation (section-drip sellerChapterOrder), so the part after the introduction is no longer always "market".
  // The rule, asserted for EVERY held part: each resumes (by the agent, the hold kept only as history), and the first of them leads
  // the re-planned chapter (scheduled); the others ride in that chapter. Counted here, before the resume.
  const heldRows7 = secs(P7).filter((s) => s.body?.delivery_decision?.state === "held_seller_replied").sort((a, b) => a.section_order - b.section_order)
  const held7 = heldRows7.map((s) => s.section_key)
  const res7 = await drive(() => drip.resumePresellForAgent(svc(), { brokerageId: B1, presentationId: P7, actorUserId: U_AGENT, now: t7 }))
  check("rule 4 (positive) — the AGENT resumes: the held part goes back on the plan (scheduled, the hold kept as history), placed by the one re-planner",
    res7.r?.ok === true && held7.length >= 1 && held7.includes("market") && res7.r?.resumed === held7.length && sec(P7, held7[0]).status === "scheduled" && held7.every((k) => sec(P7, k).body?.resumed?.by === U_AGENT && !sec(P7, k).body?.delivery_decision), { r: res7.r ?? res7.threw, held: held7 })
  const x7 = await drive(() => drip.resumePresellForAgent(svc(), { brokerageId: B2, presentationId: P7, actorUserId: U_AGENT, now: t7 }))
  check("rule 4 (negative) — another tenant cannot resume this seller's programme", x7.r?.ok === false && /not in your brokerage/.test(String(x7.r?.error)), x7.r)
  // The agent TAKES OVER: a person's own outbound message in the live window.
  const tk = new Date(Date.parse(sec(P7, "market").scheduled_for) + 60_000)
  T("messages").push({ id: u("6", 3), brokerage_id: B1, contact_id: C1, direction: "outbound", sender_type: "user", created_at: new Date(tk.getTime() - 5 * 60_000).toISOString(), body: "Hi Sam — happy to walk you through photos on Thursday." })
  const sendsTk = G.__M3.sends.length
  await drive(() => drip.deliverDueSections({ probeFetch: SIMULATED_PLAYBACK, now: tk, decide: deliverAll }, svc()))
  check("rule 4 (negative; absent at base) — the AGENT TOOK OVER: the drip pauses with the reason (paused_agent_takeover), nothing automated is sent over them",
    G.__M3.sends.slice(sendsTk).filter((s: Row) => s.metadata?.presentation_id === P7).length === 0 && secs(P7).some((s) => s.body?.delivery_decision?.state === "paused_agent_takeover"), secs(P7).map((s) => [s.section_key, s.status, s.body?.delivery_decision?.state]))

  // ── ENTITLEMENT BEFORE THE CLAIM; AN UNKNOWN PLAN STATE IS NEVER RELEASED (157J) ──
  T("listing_presentations").find((p) => p.id === P8)!.delivery_approved_at = NOW.toISOString()
  G.__M3.lapsed.add(B4)
  const s8 = sec(P8, "intro"), t8 = new Date(Date.parse(s8.scheduled_for) + 60_000)
  const sends8 = G.__M3.sends.length, portal8 = G.__M3.portal
  const r8 = (await drive(() => drip.deliverDueSections({ probeFetch: SIMULATED_PLAYBACK, now: t8, decide: deliverAll }, svc()))).r
  check("157J (negative; red at base) — a lapsed sender's due part is NOT claimed: no portal card, no send, the row stays scheduled with the gate's reason",
    sec(P8, "intro").status === "scheduled" && sec(P8, "intro").body?.send_gate?.reason === "subscription_lapsed" && G.__M3.sends.slice(sends8).every((s: Row) => s.metadata?.presentation_id !== P8) && r8?.entitlementRefused >= 1 && G.__M3.portal === portal8, { r8, row: sec(P8, "intro") })
  G.__M3.lapsed.delete(B4)
  sec(P8, "market").body = { ...sec(P8, "market").body, plan: { state: "held_sender_departed", reason: "the sending agent left the workspace" } }
  sec(P8, "market").scheduled_for = s8.scheduled_for
  const r8b = (await drive(() => drip.deliverDueSections({ probeFetch: SIMULATED_PLAYBACK, now: t8, decide: deliverAll }, svc()))).r
  check("[control] once entitled, the same due part IS sent", G.__M3.sends.slice(sends8).some((s: Row) => s.metadata?.presentation_id === P8 && s.metadata?.section_key === "intro"), r8b)
  check("157J (negative) — a part in a plan state this drip does not know (held_sender_departed) is NEVER released", sec(P8, "market").status === "scheduled" && !G.__M3.sends.some((s: Row) => s.metadata?.presentation_id === P8 && s.metadata?.section_key === "market") && r8b?.notReleasable >= 1, r8b)
  // A send the PROVIDER refuses: no delivery recorded, no video claimed, the failure on the row.
  G.__M3.failFor.add("seller5@home.test")
  sec(P8, "credibility").scheduled_for = s8.scheduled_for
  const recBefore = G.__M3.deliveryRecords.length
  await drive(() => drip.deliverDueSections({ probeFetch: SIMULATED_PLAYBACK, now: t8, decide: deliverAll }, svc()))
  const ed8 = sec(P8, "credibility").body?.email_delivery
  check("W157-35 / W157-53 (negative) — a send the provider REFUSED records NO artifact delivery and claims no video ('not_sent', the error on the row)",
    G.__M3.deliveryRecords.length === recBefore && ed8?.ok === false && ed8?.video?.state === "not_sent" && /refused/.test(String(ed8?.error)), ed8)
  G.__M3.failFor.delete("seller5@home.test")

  // ═══ §G — ENGAGEMENT + OUTCOME ═══════════════════════════════════════════════════════════════════════════════════════
  section("§G · ENGAGEMENT + OUTCOME (ruling 6) — recorded facts at their confidence; the agent's outcome transitions the journey")
  if (engMod && outcomeMod) {
    const introRow = sec(P1, "intro")
    const mid = String(introRow.body?.email_delivery?.message_id ?? "").split(".")[0]
    // WAVE 159 (Y1B): the provider's events are dated AFTER the touch went (one, two and three hours later). The first touch now
    // goes about two days out on the fifteen-day runway, so fixed hours from NOW would precede the send itself.
    const sentH = (Date.parse(String(introRow.body?.email_delivery?.attempted_at ?? NOW.toISOString())) - NOW.getTime()) / 3_600_000
    T("email_tracking").push(
      { id: u("5", 1), brokerage_id: B1, contact_id: C1, event_type: "delivered", event_at: iso(sentH + 1), url: null, metadata: { sg_message_id: mid } },
      { id: u("5", 2), brokerage_id: B1, contact_id: C1, event_type: "open", event_at: iso(sentH + 2), url: null, metadata: { sg_message_id: mid } },
      { id: u("5", 3), brokerage_id: B1, contact_id: C1, event_type: "click", event_at: iso(sentH + 3), url: "https://bucket.test/intro-reel.mp4", metadata: { sg_message_id: mid } },
    )
    T("messages").push({ id: u("6", 2), brokerage_id: B1, contact_id: C1, direction: "inbound", created_at: iso(sentH + 4), body: "Do we need to repaint before photos? Also, how long do homes sit here?\n> Will you quote this old question?\nOn Mon, Dana wrote: anything else?" })
    const eng = (await drive(() => engMod.readPresellEngagement(svc(), P1))).r
    const intro = eng?.sections?.find((s: Row) => s.sectionKey === "intro")
    check("ruling 6 (positive; absent at base) — each fact at its recorded confidence: sender receipt, provider-reported delivery, a WEAK open, a STRONG video click",
      intro?.accepted?.confidence === "sender_receipt" && intro?.delivered?.confidence === "provider_reported" && intro?.opened?.confidence === "weak" && intro?.clicked?.kind === "video" && intro?.clicked?.confidence === "strong", intro)
    check("ruling 6 (negative) — no fabricated reach: a touch nobody reported on shows NO delivery / open, and there is no blended 'reach' figure", eng?.sections?.filter((s: Row) => s.sectionKey !== "intro").every((s: Row) => !s.delivered && !s.opened) && !("reach" in (eng?.counts ?? {})), eng?.counts)
    check("ruling 6 — the seller's questions are QUOTED from their own replies (quoted history excluded), no mood or intent inferred",
      eng?.questions?.some((q: Row) => q.question === "Do we need to repaint before photos?") && eng?.questions?.some((q: Row) => q.question === "Also, how long do homes sit here?") && !eng?.questions?.some((q: Row) => /old question|anything else/.test(q.question)), eng?.questions)
    const refused = memSupabase({ listing_presentations: T("listing_presentations"), presentation_sections: T("presentation_sections") }, { refuse: { email_tracking: "permission denied" } })
    const engR = (await drive(() => engMod.readPresellEngagement(refused, P1))).r
    check("[control] a refused read is NOT MEASURED (null), never rendered as 'the seller ignored you'", engR === null)
    const bad = outcomeMod.validateMeetingOutcome({ decision: "listing_agreement_signed", agreed: "List on the 1st", actionItems: [{ what: "Order photos", owner: "", dueDate: "" }], openQuestions: [] })
    check("ruling 6 (negative) — an action item without an owner and a date is refused in words", bad.ok === false && bad.errors.some((e: string) => /owner/.test(e)) && bad.errors.some((e: string) => /date/.test(e)), bad)
    const good = outcomeMod.validateMeetingOutcome({ decision: "listing_agreement_signed", agreed: "List at the agreed strategy on the 1st", actionItems: [{ what: "Order photos", owner: "Dana", dueDate: iso(240).slice(0, 10) }], openQuestions: ["HOA approval for the sign?"] })
    const followDecide = async () => ({ optionId: "agent_follow_up", channel: "human_task", format: null, waitHours: null, rationale: "the agent owns the photo order they recorded", evidence: ["journey", "moment"], confidence: 0.9 })
    // Fresh outstanding touches on P1 for the transition (E1 is P1's booking).
    const out = (await drive(() => outcomeMod.recordMeetingOutcome(svc(), { brokerageId: B1, appointmentId: E1, actorUserId: U_AGENT, outcome: good.value, now: at(APPT_H + 8) }, { decide: followDecide }))).r
    const ev1 = T("calendar_events").find((e) => e.id === E1)!
    check("ruling 6 (positive; absent at base) — the AGENT's recorded outcome holds the decision, what was agreed, owned + dated action items and open questions",
      out?.ok === true && ev1.metadata?.meeting_outcome?.decision === "listing_agreement_signed" && ev1.metadata.meeting_outcome.action_items[0]?.owner === "Dana" && !!ev1.metadata.meeting_outcome.action_items[0]?.due_date && ev1.metadata.meeting_outcome.recorded_by === U_AGENT, out)
    check("ruling 6 — a signed agreement hands the seller to the listing / COMPLIANCE gate, never a new seller presell", out?.transition?.stage === "listing_compliance_review" && out?.transition?.gate === "representation_review" && out?.transition?.startsSellerPresell === false)
    check("ruling 6 — the follow-on is the ARBITER's proposal FROM the outcome, its basis shown (nothing sent, no timer)", out?.followOn?.optionId === "agent_follow_up" && out?.followOn?.basis?.some((b: string) => b.startsWith("decision: listing_agreement_signed")) && ev1.metadata.meeting_outcome.follow_on_proposal?.optionId === "agent_follow_up", out?.followOn)
    const cross = (await drive(() => outcomeMod.recordMeetingOutcome(svc(), { brokerageId: B2, appointmentId: E1, actorUserId: U_AGENT, outcome: good.value, now: at(APPT_H + 8) }))).r
    check("ruling 6 (negative) — another tenant cannot record an outcome on this booking", cross?.ok === false && /not in your brokerage/.test(String(cross?.error)), cross)
    const mo = src("lib/listing-presentation/meeting-outcome.ts")
    check("ruling 6 (negative) — no independent follow-up timer in the outcome path (no setTimeout / scheduled send / cadence)", mo.length > 0 && !/setTimeout|setInterval|scheduled_for|send_after|follow_up_at/.test(mo))
    check("[control] the timer scan can see a timer when one is written", /setTimeout|scheduled_for/.test("x.scheduled_for = y"))
  } else check("engagement and outcome modules exist (absent at base)", false)

  // ═══ §I — TENANT PINS ════════════════════════════════════════════════════════════════════════════════════════════════
  section("§I · TENANT PINS — the CMA reel reads THIS tenant's CMA; every read in the presell modules is pinned, keyed or a named sweep")
  const unpinned = (await (G.__M3.mem as MemClient).from("cma_reports").select("id, brokerage_id").eq("contact_id", C1).order("created_at", { ascending: false }).limit(1).maybeSingle()).data
  check("[control] the UNPINNED read ('latest CMA for this contact') does return the OTHER tenant's report — the hazard is real", unpinned?.id === CMA_B && unpinned?.brokerage_id === B2, unpinned)
  const render = await tryLoad("lib/listing-presentation/section-render.ts")
  G.__M3.reelComps = []
  // WAVE 158 (158E): the priced reel is the MEETING's — renderMeetingCmaReelForPresentation; the presell touch no longer enqueues it.
  // The tenant pin is asserted on the function that reads the priced comparables (at base: the old presell path, which still did).
  if (render) await drive(() => (render.renderMeetingCmaReelForPresentation ?? render.renderSectionsForPresentation)(P1, svc()))
  const comps = (G.__M3.reelComps as Row[]).map((c) => c.address)
  check("TENANT (negative, red at base; found by 157M.2) — the seller's CMA reel for tenant A carries tenant A's comparables only, never tenant B's",
    comps.length > 0 && comps.every((a) => /Alpha/.test(a)) && !comps.some((a) => /Foreign/.test(a)), comps)
  // THE SWEEP: every `.from(..).select(..)` read in lib/listing-presentation/* and lib/video/listing-pitch-reel.ts, comment-stripped.
  const { readdirSync } = await import("node:fs")
  const files = readdirSync(join(ROOT, "lib/listing-presentation")).filter((f: string) => f.endsWith(".ts")).map((f: string) => `lib/listing-presentation/${f}`).concat(["lib/video/listing-pitch-reel.ts"])
  const classify = (stmt: string) => /\.eq\("brokerage_id"/.test(stmt) ? "tenant" : /\.(eq|in)\("(id|presentation_id|cma_id|render_id|run_id|agent_id|user_id)"/.test(stmt) ? "keyed" : "open"
  // The NAMED cross-tenant sweeps: cron reads whose every row carries its own brokerage_id, and every later read/write pins to it.
  const NAMED_SWEEPS = new Set([
    "lib/listing-presentation/prelisting-delivery.ts presentation_sections",   // the release sweep (presentations with scheduled parts)
    "lib/listing-presentation/section-drip.ts presentation_sections",          // the due-section read (+ inner join) and the stall pulse
    "lib/listing-presentation/meeting-kit.ts listing_presentations",           // 157M.2's readiness sweep
    "lib/video/listing-pitch-reel.ts remotion_composition_renders",           // the finished pitch reels → their own agent
  ])
  const reads: Array<{ where: string; table: string; cls: string }> = []
  for (const f of files) {
    const s = src(f)
    const re = /\.from\("([a-z_]+)"\)/g
    let m: RegExpExecArray | null
    while ((m = re.exec(s))) {
      const next = s.indexOf(".from(", m.index + 6)
      const stmt = s.slice(m.index, next > 0 ? Math.min(next, m.index + 900) : m.index + 900)
      if (!/\.select\(/.test(stmt) || /\.(insert|update|upsert|delete)\(/.test(stmt.split(".select(")[0])) continue
      reads.push({ where: `${f}:${s.slice(0, m.index).split("\n").length}`, table: m[1], cls: classify(stmt) })
    }
  }
  const open = reads.filter((r) => r.cls === "open" && !NAMED_SWEEPS.has(`${r.where.split(":")[0]} ${r.table}`))
  console.log(`    sweep denominator: ${reads.length} reads in ${files.length} files — ${reads.filter((r) => r.cls === "tenant").length} tenant-pinned, ${reads.filter((r) => r.cls === "keyed").length} keyed by an already-pinned parent id, ${reads.filter((r) => r.cls === "open").length - open.length} named sweeps, ${open.length} unexplained`)
  check("TENANT — no read in the presell modules is unpinned, unkeyed and unnamed (finder + denominator above)", reads.length > 40 && open.length === 0, open)
  check("[control] the finder flags the exact shape 157M.2 found (a CMA read by contact alone)", classify(`.from("cma_reports").select("id").eq("contact_id", x).order("created_at")`) === "open" && classify(`.from("cma_reports").select("id").eq("contact_id", x).eq("brokerage_id", b)`) === "tenant")

  // ═══ §J — THE SETTINGS CONTROL (rules 5 + 7) ═════════════════════════════════════════════════════════════════════════
  section("§J · THE SETTINGS CONTROL — the recorded approval mode and the postal kit, through the server actions the panel calls")
  const cc = await tryLoad("app/actions/command-center.ts")
  if (cc && typeof cc.setPrelistingPresellPolicyAction === "function" && typeof cc.getPrelistingPresellPolicyAction === "function") {
    const mode = { baseProgramme: "autonomous", likeness: "human_release", unapprovedArtifact: "send_alternate" }
    const settingsOf = (b: string) => T("brokerage_settings").find((s) => s.brokerage_id === b)?.settings?.prelisting_presell ?? null
    const B1before = JSON.stringify(settingsOf(B1))
    G.__M3.sessionUser = U_AGENT
    const agentTry = (await drive(() => cc.setPrelistingPresellPolicyAction({ ...mode, postalKit: { enabled: true, maxUsdPerKit: 5 } }))).r
    const agentRead = (await drive(() => cc.getPrelistingPresellPolicyAction())).r
    check("rules 5/7 (negative) — a seat WITHOUT authority (an agent) can neither read nor change the presell policy; nothing is saved", agentTry?.ok === false && agentRead?.ok === false && JSON.stringify(settingsOf(B1)) === B1before, { agentTry, agentRead })
    G.__M3.sessionUser = U_B2ADMIN
    const other = (await drive(() => cc.setPrelistingPresellPolicyAction({ ...mode, postalKit: { enabled: true, maxUsdPerKit: 9 } }))).r
    check("rules 5/7 (negative) — another tenant's admin saves only THEIR tenant (the tenant is the session's; this tenant's policy is untouched)", other?.ok === true && JSON.stringify(settingsOf(B1)) === B1before && settingsOf(B2)?.postal_kit?.max_usd_per_kit === 9, { other, b1: settingsOf(B1) })
    G.__M3.sessionUser = U_ADMIN
    const zero = (await drive(() => cc.setPrelistingPresellPolicyAction({ ...mode, postalKit: { enabled: true, maxUsdPerKit: 0 } }))).r
    const nan = (await drive(() => cc.setPrelistingPresellPolicyAction({ ...mode, postalKit: { enabled: true, maxUsdPerKit: "lots" as unknown as number } }))).r
    const badMode = (await drive(() => cc.setPrelistingPresellPolicyAction({ ...mode, likeness: "anything" as never }))).r
    check("rule 7 (negative) — a cap of zero, a non-number cap or an unlisted mode is refused in words, and nothing is saved", zero?.ok === false && nan?.ok === false && badMode?.ok === false && JSON.stringify(settingsOf(B1)) === B1before, { zero, nan, badMode })
    const read0 = (await drive(() => cc.getPrelistingPresellPolicyAction())).r
    check("rules 5/7 — the panel's read: the defaults (a person releases), what this seat may change (answered by the server), the kit cost and what is still needed",
      read0?.ok === true && read0.defaults.baseProgramme === "human_release" && read0.defaults.likeness === "human_release" && read0.canEditPostalKit === true && read0.kitCostUsd > 0 && read0.kitStillNeeded.length >= 1 && (read0.version === null || typeof read0.version === "number"), read0)
    const saved = (await drive(() => cc.setPrelistingPresellPolicyAction({ ...mode, postalKit: { enabled: true, maxUsdPerKit: 5 } }))).r
    const read1 = (await drive(() => cc.getPrelistingPresellPolicyAction())).r
    check("rules 5/7 (positive) — the principal's save is recorded (mode + kit + cap) and the read-back shows it", saved?.ok === true && settingsOf(B1)?.base_programme === "autonomous" && settingsOf(B1)?.postal_kit?.enabled === true && read1?.policy?.postalKit?.maxUsdPerKit === 5, { saved, s: settingsOf(B1) })
    // CONTROL: the next run reads it — a fresh B1 presentation is now released by the recorded autonomous mode, and the kit is ordered.
    T("listing_presentations").push({ id: P9, brokerage_id: B1, contact_id: C1, agent_id: A1, agent_user_id: U_AGENT, property_address: "9 Ninth St, Austin TX", presentation_type: "listing", appointment_at: iso(240), appointment_id: null, delivery_approved_at: null, cma_mid_value: 1, slide_deck: { slides: [] }, state: "TX", status: "ready" })
    await drive(() => drip.materializePresentationSections(P9, svc()))
    const rel9 = (await drive(() => rel.proposePrelistingDeliveryWhenReady(P9, svc(), { now: NOW }))).r
    const kitBefore = G.__M3.kitSends
    const k9 = kit ? (await drive(() => kit.handler({ runId: "r9", chainKey: "listing-appt-prep", brokerageId: B1, contactId: C1, agentUserId: U_AGENT, metadata: { appointment_id: E1, appointment_date: iso(240), property_data: { address: "9 Ninth St", city: "Austin" } }, previousStepOutputs: {} }))).r : null
    check("[control] the save changes the next run: the programme is released by the recorded mode and the postal kit is ordered under the new cap",
      rel9?.released === true && G.__M3.kitSends === kitBefore + 2 && k9?.output?.kit_dispatched === true, { rel9, k9: k9?.output })
    const panel = ((s: string) => { const i = s.indexOf("MOVED HERE VERBATIM from app/dashboard/settings/components/prelisting-presell-panel.tsx"); if (i < 0) return src("app/dashboard/settings/components/prelisting-presell-panel.tsx"); const j = s.indexOf("MOVED HERE VERBATIM from ", i + 10); return stripComments(s.slice(i, j < 0 ? undefined : j)) })(existsSync(join(ROOT, "app/dashboard/settings/settings-control-os-client.tsx")) ? readFileSync(join(ROOT, "app/dashboard/settings/settings-control-os-client.tsx"), "utf8") : ""), host = src("app/dashboard/settings/settings-control-os-client.tsx")
    check("rules 5/7 — the control is ON the existing settings surface beside the held-message window, and calls exactly these two actions", /PrelistingPresellPanel/.test(host) && /getPrelistingPresellPolicyAction/.test(panel) && /setPrelistingPresellPolicyAction/.test(panel) && /canEditPostalKit/.test(panel))
    G.__M3.sessionUser = null
  } else check("the presell settings actions exist (absent at base)", false)

  // ── Source shape (stripped) ──
  section("§H · SHAPE — the one sender, the one resolver, the session-gated outcome door")
  const sd = src("lib/listing-presentation/section-drip.ts")
  check("W157-46 — the drip resolves every video through THE resolver (resolvePlayableVideo) and sends through dispatchEmail only", /resolvePlayableVideo/.test(sd) && /dispatchEmail/.test(sd) && !/\bsendEmail\(/.test(sd))
  const cp = src("app/actions/listing-appointment-copilot.ts")
  check("ruling 6 / rule 4 — the outcome and resume doors are session-gated (the agent or a tenant admin; tenant from the session) and ledgered", /recordListingMeetingOutcome/.test(cp) && /resumeListingPresellDrip/.test(cp) && (cp.match(/ledgerSessionAction\(/g) ?? []).length >= 2 && /auth\.getUser\(\)/.test(cp) && /TENANT_ADMIN_USER_TYPES/.test(cp) && /ledgerSessionAction/.test(cp))

  console.log(`\n${passed} passed, ${failed} failed`)
  console.log(failed === 0 ? "WAVE157_M3_PASS" : "WAVE157_M3_FAIL")
  if (failed) for (const f of fails) console.log(`  - ${f}`)
  console.log(`BLIND SPOTS: SIMULATED throughout (in-memory PostgREST with the drip's inner join emulated in this guard; dispatchEmail, the portal fan-out, the door-link grant, Lob and the renderers are counted stubs). The human release and the video approval are simulated by writing the exact columns their executors write (executeAction / approveMarketingAssetAction were not driven). The real dispatchEmail suppression gate is not exercised here. The planning-timeout check waits on the real ${"planned"} latency budget (a real timer, not a sleep). Provider open/click events are seeded rows shaped like the SendGrid webhook's; the webhook itself is not driven.`)
  process.exit(failed ? 1 : 0)
}
main().catch((e) => { console.error(e); process.exit(1) })
