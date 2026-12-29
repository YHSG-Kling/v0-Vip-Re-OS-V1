#!/usr/bin/env tsx
/**
 * scripts/wave158-e-guard.ts — wave 158, lane 158E. THEM-FIRST SELLER BOOKING, THE UPGRADE INTERVIEW, AND THE AGENT-AVATAR
 * PRESELL CHAPTERS — driven.
 *
 * Survivors extended (never re-created): lib/cma/seller-upgrades.ts (THE seller intake + THE one read of what the seller did to
 * the home), lib/workflow-orchestrator/chains/listing-appt-prep.ts (the ONE booking trigger opens the intake for every door),
 * lib/listing-presentation/section-drip.ts (planner, stops, short-notice acknowledgement, email), presell-policy.ts (release of
 * the EXACT revision under live consent), section-narration(.ts|-orchestrator.ts) (them-first chapters, the consent gate),
 * lib/workflow/intelligence/listing-presentation-builder.ts (seller-stated citations in the CMA narrative).
 *
 * SIMULATED: the database is scripts/in-memory-supabase.ts (with the drip's one inner join emulated); dispatchEmail, the portal
 * fan-out, the entitlement gate, the voiceover synthesis and the renderers are COUNTED stubs installed with node:module
 * registerHooks. No send, no provider, no render, no charge, no network.
 *
 *   §A  T07 — one intake from every door; provenance; agent edits attributed; nothing pre-filled; the CMA narrative cites it.
 *   §B  T08 — no upgrades → a genuinely different plan.
 *   §C  T09 — the seven-full-day series: spaced, price-withheld, them-first chapters, narrated only under live consent.
 *   §D  T10 — reschedule re-plans only the unsent touches.
 *   §E  T11 — short notice: a compressed series only after the agent's recorded acknowledgement.
 *   §F  T12 — a decided meeting / signed, live, closed or cancelled listing receives no stale touch.
 *   §G  T13 — no false "video sent"; the receipt names the verified URL; the approval binds the exact revision; consent at send.
 *   SECOND FOLLOW-UP: §D adds T10 POSITIVE/NEGATIVE (a sent touch is never re-sent; a cancelled booking's / opted-out seller's
 *   touches are not re-planned), §G2 T13 POSITIVE/NEGATIVE (pending / failed / unreachable renders driven to the receipt), §L the
 *   agent's seller-intake desk (issueSellerIntakeLink, the card's wiring and labels) and the seller's token door's ledger receipts.
 *   §M  THE MEETING REEL'S CALLER — drip enrollment queues exactly ONE priced reel per presentation (keyed to it, attached to no
 *       section, never on a send path); a re-run reuses it; no CMA → the skip in words and enrollment still succeeds.
 *
 * TIME: every date derives from the run (an hour-floored now). RED AT BASE: W158E_ROOT=<pre-wave tree>.
 */
import { existsSync, readFileSync, statSync } from "node:fs"
import { createHash } from "node:crypto"
import { join } from "node:path"
import { pathToFileURL } from "node:url"
import { registerHooks } from "node:module"
import { stripComments } from "./strip-comments"
import { memSupabase, type MemClient, type Row } from "./in-memory-supabase"
import { mentionsFigure, figureFinderControl } from "./figure-absence"
import { makeSimulatedPlaybackFetch } from "./simulated-playback-fetch"
// WAVE 159 (round Y, lane Y1B): the sender now PROBES the stored file before a video rides a touch (readVideoRendition). The
// probe reads SIMULATED files (scripts/simulated-playback-fetch.ts) — never the network; an address it was not told about is a 404.
const SIMULATED_PLAYBACK = makeSimulatedPlaybackFetch()

const ROOT = process.env.W158E_ROOT || process.cwd()
process.env.NEXT_PUBLIC_APP_URL = "https://app.test"
let passed = 0, failed = 0
const fails: string[] = []
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; console.log(`  ✓ ${name}`) } else { failed++; fails.push(name); console.log(`  ✗ ${name}${detail !== undefined ? `\n      ${JSON.stringify(detail)?.slice(0, 600)}` : ""}`) }
}
const section = (s: string) => console.log(`\n═══ ${s} ═══`)
const src = (f: string) => { const p = join(ROOT, f); return existsSync(p) ? stripComments(readFileSync(p, "utf8")) : "" }

// ── ids ──────────────────────────────────────────────────────────────────────────────────────────────────────────────────
const u = (p: string, n: number) => `${p}${String(n).padStart(7, "0")}-0000-4000-8000-000000001580`
const B1 = u("b", 1), B2 = u("b", 2), B9 = u("b", 9)
const U_AGENT = u("a", 1), A1 = u("e", 1)
const C1 = u("c", 1), C2 = u("c", 2), C3 = u("c", 3), C4 = u("c", 4), C5 = u("c", 5), C6 = u("c", 6)
const E1 = u("d", 1), E2 = u("d", 2), E_SOLD = u("d", 3), E_DEC = u("d", 4), E_OK = u("d", 5), E_STALE = u("d", 6), E_SHORT = u("d", 7), E_ACK = u("d", 8)
const L1 = u("1", 1), L_SOLD = u("1", 2), L_OK = u("1", 3)
const P_SOLD = u("f", 1), P_DEC = u("f", 2), P_OK = u("f", 3), P_STALE = u("f", 4), P_RES = u("f", 5), P_SHORT = u("f", 6), P_ACK = u("f", 7), P_NARR = u("f", 8)
const V_OK = u("9", 1), V_STALE = u("9", 2)
// SECOND FOLLOW-UP — T10 (reschedule: sent / cancelled / opted out) and T13 (pending / failed / unreachable renders to the receipt).
const C7 = u("c", 7), C8 = u("c", 8), C9 = u("c", 9), C10 = u("c", 10), C11 = u("c", 11), C12 = u("c", 12)
const E_T10C = u("d", 9), E_T10O = u("d", 10), E_PEND = u("d", 11), E_FAIL = u("d", 12), E_UNR = u("d", 13), E_UNR2 = u("d", 14)
const P_T10C = u("f", 9), P_T10O = u("f", 10), P_T10S = u("f", 11), P_PEND = u("f", 12), P_FAIL = u("f", 13), P_UNR = u("f", 14), P_UNR2 = u("f", 15)
const V_PEND = u("9", 3), V_FAIL = u("9", 4), V_UNR = u("9", 5), V_UNR2 = u("9", 6)
// DG-02 (wave 159 round Y): two more T13 sellers whose APPROVED chapter video speaks in a clone with no grant for this reach —
// the agent WITHDREW it after the approval, or granted it for other channels than e-mail.
const C13 = u("c", 13), C14 = u("c", 14), E_TWG = u("d", 15), E_TWN = u("d", 16), P_TWG = u("f", 19), P_TWN = u("f", 20), V_TWG = u("9", 7), V_TWN = u("9", 8)
const CMA_A = u("3", 1), CMA_B = u("3", 2), SEC_CMA = u("4", 1)
// §M — the meeting reel's caller: a seller WITH this tenant's CMA (C1) and one with none (C6).
const P_REEL = u("f", 16), P_NOCMA = u("f", 17), P_REFUSE = u("f", 18)
const VOICE = "el_voice_158e", VOICE_GONE = "el_voice_158e_withdrawn", VOICE_NARROW = "el_voice_158e_no_email"

// ── seams ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────
const G = globalThis as any
G.__W158E = { mem: null as MemClient | null, sends: [] as Row[], voiceovers: 0, lapsed: new Set<string>(), reelCalls: [] as Row[], triggerCalls: [] as Row[], transitions: 0 }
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
G.__W158E.service = () => joined(G.__W158E.mem)

const BY_SPEC: Record<string, string> = {
  "server-only": "export {}",
  "@/lib/supabase/service": "export function createServiceClient(){ return globalThis.__W158E.service() }",
  "@/lib/providers/dispatch": "export async function dispatchEmail(p){ const M = globalThis.__W158E; M.sends.push(p); return { success: true, messageId: 'sg' + M.sends.length + '.f', providerKey: 'sendgrid' } }",
  "@/lib/storage/signed-doc-url": `export * from ${JSON.stringify(pathToFileURL(join(ROOT, "lib/storage/signed-doc-url.ts")).href)}; export async function grantDoorLinksInText(_s, t){ return { ok: true, text: t } }`,
  "@/lib/security/secret-crypto": "export const encryptSecret = (x) => x; export const decryptSecret = (x) => x; export const isEncrypted = () => false",
  "@/lib/platform/site-url": "export function siteUrl(){ return 'https://app.test' }",
  "@/lib/kernel/event-fanout": "export async function writePortalUpdate(){}",
  "@/lib/kernel/events": "export const KernelEvent = { PRESENTATION_SECTION_DELIVERED: 'presentation_section_delivered' }",
  "@/lib/video/avatar-render-orchestrator": "export async function resolveAvatarCompositeState(){ return { state: 'not_declared' } }",
  "@/lib/events/lifecycle-event-core": "export async function recordLifecycleEvent(){ return { ok: true, deduped: false, event: null, dispatched: false } }",
  "@/lib/events/dispatcher-registry": "export function getRegisteredEventDispatcher(){ return async () => {} }",
  "@/lib/orchestrator/internal": "export async function orchestrateEvent(){}",
  "@/lib/workflow-orchestrator/engine": "export async function cancelRun(){ return { success: true } }",
  "@/lib/kernel/agent-identity-resolver": "export async function resolveUserIdToAgentRecord(){ return null }; export async function resolveAgentRecordToUserId(){ return null }",
  "@/lib/kernel/notification-engine": "export async function processKernelEvent(){ return {} }",
  // FIXTURE MOVED (wave 160 integration): the seam gains the export the merged lanes import (F1 legacyBoxPhoneConsent — the real pure rule; F2 quickBooksRequestId; F1 recordBestEffortLoss).
  "@/lib/kernel/write-sentinel": "export async function sentinelWrite(_s, q){ const r = await q; return !r.error }; export async function recordBestEffortLoss(){}",
  "@/lib/billing/billing-access": "export async function mayUseAndAfford(i){ return globalThis.__W158E.lapsed.has(i.brokerageId) ? { allowed: false, reason: 'sponsor_seat_expired', plan: null, remainingBudget: null } : { allowed: true, reason: 'ok', plan: null, remainingBudget: null } }; export const BILLING_NOTICE_SOURCES = new Set()",
  "@/lib/documents/artifact-producer": existsSync(join(ROOT, "lib/documents/artifact-producer.ts"))
    ? `export * from ${JSON.stringify(pathToFileURL(join(ROOT, "lib/documents/artifact-producer.ts")).href)}; import * as R from ${JSON.stringify(pathToFileURL(join(ROOT, "lib/documents/artifact-producer.ts")).href)}; export async function recordArtifactDeliveriesInSentBody(s, i){ return R.recordArtifactDeliveriesInSentBody(s, i) }`
    : "export async function recordArtifactDeliveriesInSentBody(){ return { recorded: 0, skipped: [] } }",
  // The REAL module (seller-cma's graph imports its other exports), with the brief read overridden.
  "@/lib/kernel/brand-voice": `export * from ${JSON.stringify(pathToFileURL(join(ROOT, "lib/kernel/brand-voice.ts")).href)}; export async function loadSenderVoiceBrief(){ return { version: 'v1', tagline: 'Calm plans.' } }`,
  "next/cache": "export function revalidatePath(){}; export function revalidateTag(){}",
  // The PRICED reel's enqueue, CAPTURED (which comparables, with which prices, would be burned into a reel) — never rendered.
  // It writes the row the real enqueue writes (remotion_composition_renders, status queued) so a re-run can SEE it (§M).
  "@/lib/video/cma-reel-orchestrator": "export const CMA_REEL_COMPOSITION_ID = 'CMAReel'; export async function enqueueCmaReelRender(i){ const M = globalThis.__W158E; M.reelCalls.push(i); const id = 'reel-' + M.reelCalls.length; (M.mem.tables.remotion_composition_renders ??= []).push({ id, brokerage_id: i.brokerageId, composition_id: 'CMAReel', agent_user_id: i.agentUserId ?? null, entity_type: i.entityType ?? null, entity_id: i.entityId ?? null, render_status: 'queued', output_url: null, input_props: { comps: i.comparables }, requested_via: i.requestedVia ?? 'api', created_at: new Date().toISOString() }); return { ok: true, renderId: id } }",
  // No model is ever called from this guard: the narration falls back to its deterministic script.
  "@/lib/ai/generate": "export async function generateAIText(){ throw new Error('no model in the wave158-e guard') }",
  "@/lib/video/reel-brand": "export async function resolveReelBrand(){ return { primaryColor: '#1f3a5f', accentColor: '#c8a24a', brokerageName: 'Harbour & Co.', logoUrl: null } }",
  "@/lib/listing-presentation/marketing-system-resolver": "export async function resolveMarketingSystem(){ return { text: '', claims: [] } }",
  // THE VOICE IS NEVER SYNTHESIZED HERE — counted: the consent gate decides whether this is reached at all.
  "@/lib/video/reel-voiceover": "export async function prepareReelVoiceover(){ globalThis.__W158E.voiceovers++; return null }",
  "@/lib/video/video-metering": "export async function gateVideoCreation(){ return { allowed: false, reason: 'stub' } }; export async function meterVideoCreation(){}",
}
// The section renders stay stubbed for the drip; the MEETING REEL is the REAL producer (its enqueue is the counted stub above),
// re-exported only where the tree has it — at base the drip never asks for it.
const HAS_MEETING_REEL = /export async function renderMeetingCmaReelForPresentation\b/.test(stripComments(existsSync(join(ROOT, "lib/listing-presentation/section-render.ts")) ? readFileSync(join(ROOT, "lib/listing-presentation/section-render.ts"), "utf8") : ""))
const RELATIVE_STUBS: Record<string, string> = {
  "./section-render": "export async function renderSectionsForPresentation(){ return { rendered: 0, skipped: 0, refused: 0, refusals: [] } }"
    + (HAS_MEETING_REEL ? `; export { renderMeetingCmaReelForPresentation } from ${JSON.stringify(pathToFileURL(join(ROOT, "lib/listing-presentation/section-render.ts")).href)}` : ""),
  "./section-narration-orchestrator": "export async function narratePresentationSections(){ return { sections: 0, avatarNarrated: 0, voiceOnly: 0, onScreenOnly: 0, hasVoiceClone: false, hasAvatarSource: false, avatarSubmitted: 0, avatarSkipped: [], refusals: [] } }",
}
// Stubbed ONLY for the voice-command door's module (execution-engine.ts): the session, the stage machine and the trigger (CAPTURED —
// which booking row, which origin, which tenant the door hands the one trigger). Everything else that module imports is real.
const VOICE_DOOR_STUBS: Record<string, string> = {
  "@/lib/supabase/server": `export async function createClient(){ const c = globalThis.__W158E.service(); return new Proxy(c, { get(t, p){ return p === "auth" ? { getUser: async () => ({ data: { user: { id: globalThis.__W158E.sessionUser ?? ${JSON.stringify(U_AGENT)} } }, error: null }) } : t[p] } }) }`,
  "@/lib/kernel/api-auth": `export async function requireAuth(){ return { ok: true, userId: ${JSON.stringify(U_AGENT)}, brokerageId: ${JSON.stringify(B1)} } }`,
  "@/lib/kernel/lifecycle": "export async function transitionLifecycle(){ globalThis.__W158E.transitions++; return { success: true } }",
  "@/lib/kernel/agent-identity": "export async function resolveAgentId(){ return null }",
  "@/lib/workflow-orchestrator/chains/listing-appt-prep": "export async function fireListingAppointmentSetForBooking(_svc, p){ globalThis.__W158E.triggerCalls.push(p); return { status: 'started', runId: 'run-1' } }",
}
const HOME_VALUE_STUBS: Record<string, string> = {
  "@/lib/platform/acting-context": "export async function decideClaimedTenant(){ return { ok: false } }",
  "@/lib/kernel/emit": "export async function emitKernelEvent(){}",
  "@/lib/contact-pipeline/contact-capture": "export function legacyBoxPhoneConsent(t, c, r){ const textMatched = typeof c === 'string' && c.trim() === r; return { given: t === true && textMatched, textMatched } }; export async function captureContact(){ return { ok: false } }; export async function captureConsentedContact(){ return { ok: false } }; export function consentGrantsFromComponent(){ return [] }; export async function resolveConsentBrand(){ return null }",
  "@/lib/campaigns/contact-sources": "export const CONTACT_SOURCE_HOME_VALUE = 'home_value'",
  "@/lib/campaign-sequences/auto-enroll": "export async function autoEnrollContact(){}",
  "@/lib/kernel/portal-value": "export async function pushPortalValueCard(){}",
  "@/lib/home-value/report-email": "export function composeHomeValueReportEmail(){ return { subject: '', html: '', text: '' } }",
}
const dataUrl = (code: string) => `data:text/javascript,${encodeURIComponent(code)}`
function aliasPath(rel: string): string | null {
  for (const c of [rel, `${rel}.ts`, `${rel}.tsx`, `${rel}/index.ts`]) { const p = join(ROOT, c); if (existsSync(p) && !statSync(p).isDirectory()) return p }
  return null
}
registerHooks({
  resolve(spec: string, ctx: any, next: any) {
    if (BY_SPEC[spec] !== undefined) return { url: dataUrl(BY_SPEC[spec]), shortCircuit: true }
    if (VOICE_DOOR_STUBS[spec] !== undefined && /seller-listing\/execution-engine|actions\/seller-cma/.test(String(ctx?.parentURL ?? ""))) return { url: dataUrl(VOICE_DOOR_STUBS[spec]), shortCircuit: true }
    // WAVE 159 (159D, R2E-15a): seller-cma's loaders now ask THE session resolver and the portal rule (lib/auth/require-caller.ts,
    // lib/portal/require-contact-access.ts) — they build the session client themselves, so the same session stub reaches them
    // and the REAL gate runs (U_AGENT, the listing's agent, passes the one listing reach rule).
    if (spec === "@/lib/supabase/server" && /auth\/require-caller|portal\/require-contact-access/.test(String(ctx?.parentURL ?? ""))) return { url: dataUrl(VOICE_DOOR_STUBS[spec]), shortCircuit: true }
    // SECOND FOLLOW-UP: the agent's intake desk (copilot actions — the session is U_AGENT) and the seller's public token door
    // (home-value — its booking / capture imports are not on the intake path, so they are stubbed for that module only).
    if (spec === "@/lib/supabase/server" && /actions\/(listing-appointment-copilot|home-value)/.test(String(ctx?.parentURL ?? ""))) return { url: dataUrl(VOICE_DOOR_STUBS[spec]), shortCircuit: true }
    if (HOME_VALUE_STUBS[spec] !== undefined && /actions\/home-value/.test(String(ctx?.parentURL ?? ""))) return { url: dataUrl(HOME_VALUE_STUBS[spec]), shortCircuit: true }
    if (RELATIVE_STUBS[spec] !== undefined && String(ctx?.parentURL ?? "").includes("section-drip")) return { url: dataUrl(RELATIVE_STUBS[spec]), shortCircuit: true }
    const aliased = spec.startsWith("@/") ? aliasPath(spec.slice(2)) : null
    return aliased ? { url: pathToFileURL(aliased).href, shortCircuit: true } : next(spec, ctx)
  },
})
const tryLoad = async (p: string): Promise<any> => {
  if (!existsSync(join(ROOT, p))) { console.log(`  · ${p} does not exist in ${ROOT}`); return null }
  try { return await import(pathToFileURL(join(ROOT, p)).href) } catch (e) { console.log(`  · ${p} not loadable here (${(e as Error).message.slice(0, 160)})`); return null }
}
const quiet = async (fn: () => Promise<any>): Promise<any> => {
  const w = console.warn, e = console.error, l = console.log
  console.warn = () => {}; console.error = () => {}; console.log = () => {}
  try { return await fn() } finally { console.warn = w; console.error = e; console.log = l }
}
async function drive(fn: () => Promise<any>): Promise<{ r: any; threw: string | null }> {
  try { return { r: await quiet(fn), threw: null } } catch (e) { return { r: undefined, threw: (e as Error)?.message ?? String(e) } }
}

// ── TIME: from the run ───────────────────────────────────────────────────────────────────────────────────────────────────
const NOW = new Date(Math.floor(Date.now() / 3_600_000) * 3_600_000)
const at = (h: number) => new Date(NOW.getTime() + h * 3_600_000)
const iso = (h: number) => at(h).toISOString()
const T = (t: string): Row[] => (G.__W158E.mem as MemClient).tables[t] ?? []
const deliverAll = async () => ({ optionId: "deliver", channel: "email", format: null, waitHours: null, rationale: "the next part helps the seller now", evidence: ["history"], confidence: 0.9 })
const fn = (m: any, k: string) => (m && typeof m[k] === "function" ? m[k] : null)

// DG-02 (wave 159 round Y): A CLONE REACHES THE SELLER ONLY UNDER ITS OWNER'S LIVE TWIN GRANT FOR THIS REACH. The presell send
// asks presell-policy readTwinGrantAtSend → speech-route checkTwinGrant (e-mail, a known contact, presentation narration, playback).
// The row is the shape the one writer stores (lib/did/voice-consent.ts) — the same rows test:wave159-y7a and test:wave159-y8 prove
// the gate on; the versions are read from lib/did/contract.ts so a re-issued wording cannot leave this fixture behind.
const TWIN_CHANNELS = ["in_app", "client_portal", "email", "text_message", "phone_inbound", "phone_outbound", "website_embed", "social_post", "print_qr_page"]
function seedTwinGrant(voice: string, o: { revokedAt: string | null; channels: string[] }): void {
  const contract = src("lib/did/contract.ts")
  const ver = (re: RegExp, fallback: string) => re.exec(contract)?.[1] ?? fallback
  const GRANT_V = ver(/version: "(twin-grant-[^"]+)"/, "twin-grant-absent-at-this-root")
  const agent = T("agents").find((a) => a.id === A1)
  if (agent) agent.is_active = true
  const profiles = T("agent_voice_profiles")
  const prof = profiles.find((p) => p.elevenlabs_voice_id === voice)
  const ready = { id: `vp-158e-${voice}`, agent_id: A1, brokerage_id: B1, elevenlabs_voice_id: voice, training_status: "ready", is_default: voice === VOICE }
  if (prof) Object.assign(prof, ready); else profiles.push(ready)
  const consents = T("agent_voice_consents")
  for (let i = consents.length - 1; i >= 0; i--) if (consents[i].elevenlabs_voice_id === voice) consents.splice(i, 1)
  consents.push({
    id: `vc-158e-${voice}`, brokerage_id: B1, agent_id: A1, elevenlabs_voice_id: voice, consent_version: ver(/version: "(voice-consent-[^"]+)"/, "voice-consent-unregistered-at-this-root"),
    wording_status: "pending_owner_counsel_approval", consented_by_user_id: U_AGENT, consented_at: iso(-48), source: "confirmation",
    revoked_at: o.revokedAt, revoked_by_user_id: o.revokedAt ? U_AGENT : null, voice_owner_user_id: U_AGENT,
    allowed_uses: ["video_narration", "presentation_clips", "marketing_reels"], expires_at: null, provider: "elevenlabs", provider_product: "pvc",
    challenge_kind: "provider_generated_challenge", challenge_version: ver(/product: "pvc", version: "([^"]+)"/, "unregistered-at-this-root"),
    provider_verification_status: "verified", provider_verified_voice_id: voice, clone_account: "voice_owner_own_account",
    provider_response: { simulated: "SIMULATED provider verification stub — no provider was called" },
    twin_grant: {
      grantVersion: GRANT_V, channels: o.channels, domains: [], recipientClasses: ["known_contacts"], scriptClasses: ["model_generated"],
      identity: { method: "authenticated_session", userId: U_AGENT }, recordingMethod: "grantor_in_app_click", recordedByUserId: U_AGENT,
      device: { ip: "203.0.113.9", userAgent: "SIMULATED-UA/1.0 (wave158-e guard)", noticeVersion: GRANT_V }, evidenceNote: null,
    },
    evidence_sha256: "0".repeat(64), likeness_ids: [],
  })
}

function world(): MemClient {
  const pres = (id: string, c: string, ev: string | null, apptH: number, over: Row = {}): Row => ({ id, brokerage_id: B1, contact_id: c, agent_id: A1, agent_user_id: U_AGENT, property_address: "742 Evergreen Ter, Austin TX", presentation_type: "listing", appointment_at: iso(apptH), appointment_id: ev, delivery_approved_at: null, delivery_approved_by: null, cma_low_value: 500000, cma_mid_value: 525000, cma_high_value: 550000, cma_narrative: "Low inventory and steady demand.", slide_deck: { slides: [] }, state: "TX", status: "ready", ...over })
  const ev = (id: string, c: string, over: Row = {}): Row => ({ id, brokerage_id: B1, status: "scheduled", metadata: { lead_time_policy: { mode: "standard", full_programme_available: true } }, entity_type: "contact", entity_id: c, agent_user_id: U_AGENT, start_at: iso(200), ...over })
  return memSupabase({
    brokerages: [{ id: B1, name: "Harbour & Co." }, { id: B2, name: "Second Realty" }],
    users: [{ id: U_AGENT, brokerage_id: B1, user_type: "agent", first_name: "Dana", last_name: "Reyes", email: "dana@harbour.test" }],
    agents: [{ id: A1, user_id: U_AGENT, brokerage_id: B1 }],
    contacts: [C1, C2, C3, C4, C5, C6, C7, C8, C9, C10, C11, C12, C13, C14].map((id, i) => ({ id, brokerage_id: B1, email: `seller${i + 1}@home.test`, email_opt_out: false, email_unsubscribed: false, opted_out_at: null, deleted_at: null, dnc_status: false, first_name: "Sam", last_name: "Seller" })),
    calendar_events: [
      ev(E1, C1), ev(E2, C1),
      ev(E_SOLD, C2, { entity_type: "listing", entity_id: L_SOLD }),
      ev(E_DEC, C3, { metadata: { lead_time_policy: { mode: "standard", full_programme_available: true }, meeting_outcome: { decision: "chose_another_agent", recorded_at: iso(-1) } } }),
      ev(E_OK, C4, { entity_type: "listing", entity_id: L_OK }),
      ev(E_STALE, C5),
      ev(E_SHORT, C6, { metadata: {} }),
      ev(E_ACK, C6, { metadata: { lead_time_policy: { mode: "short_notice", full_programme_available: false, short_notice: { acknowledged_by_user_id: U_AGENT, initiated_by: "seller", reason: "seller travels next week", acknowledged_at: iso(-1) } } } }),
      ev(E_T10C, C7), ev(E_T10O, C8), ev(E_PEND, C9), ev(E_FAIL, C10), ev(E_UNR, C11), ev(E_UNR2, C12), ev(E_TWG, C13), ev(E_TWN, C14),
    ],
    // L1 names its agent (A1 = U_AGENT's agents row): the CMA loaders now pass only the listing's agent or a seat with reach (159D, R2E-15a).
    listings: [{ id: L1, brokerage_id: B1, status: "draft", agent_id: A1 }, { id: L_SOLD, brokerage_id: B1, status: "sold" }, { id: L_OK, brokerage_id: B1, status: "draft" }],
    listing_presentations: [
      pres(P_SOLD, C2, E_SOLD, 192), pres(P_DEC, C3, E_DEC, 192), pres(P_OK, C4, E_OK, 192), pres(P_STALE, C5, E_STALE, 192),
      pres(P_RES, C1, E1, 192), pres(P_SHORT, C6, E_SHORT, 48), pres(P_ACK, C6, E_ACK, 48), pres(P_NARR, C1, null, 192),
      pres(P_T10C, C7, E_T10C, 192), pres(P_T10O, C8, E_T10O, 192), pres(P_T10S, C1, E1, 192),
      pres(P_PEND, C9, E_PEND, 192), pres(P_FAIL, C10, E_FAIL, 192), pres(P_UNR, C11, E_UNR, 192), pres(P_UNR2, C12, E_UNR2, 192),
      pres(P_REEL, C1, null, 192), pres(P_NOCMA, C6, null, 192), pres(P_REFUSE, C1, null, 192),
      pres(P_TWG, C13, E_TWG, 192), pres(P_TWN, C14, E_TWN, 192),
    ],
    ai_video_projects: [
      { id: V_OK, brokerage_id: B1, agent_id: A1, status: "completed", video_url: "https://bucket.test/approved-revision.mp4", thumbnail_url: "https://bucket.test/approved.jpg", compliance_status: "passed", approval_status: "approved", approved_at: iso(-5), completed_at: iso(-6), video_provider: "did", provider_voice_id: VOICE, provider_metadata: {} },
      { id: V_STALE, brokerage_id: B1, agent_id: A1, status: "completed", video_url: "https://bucket.test/RE-RENDERED-after-approval.mp4", thumbnail_url: null, compliance_status: "passed", approval_status: "approved", approved_at: iso(-6), completed_at: iso(-2), video_provider: "did", provider_voice_id: VOICE, provider_metadata: {} },
      // T13 (second follow-up): approved, current revisions that are NOT playable by the seller — still rendering, failed, or
      // finished at an address no inbox can open. Each carries a marker in its URL so the e-mail can be searched for it.
      { id: V_PEND, brokerage_id: B1, agent_id: A1, status: "generating", video_url: "https://bucket.test/PENDING-partial.mp4", thumbnail_url: null, compliance_status: "passed", approval_status: "approved", approved_at: iso(-5), completed_at: null, video_provider: "did", provider_voice_id: VOICE, provider_metadata: {} },
      { id: V_FAIL, brokerage_id: B1, agent_id: A1, status: "failed", video_url: "https://bucket.test/FAILED-render.mp4", thumbnail_url: null, compliance_status: "passed", approval_status: "approved", approved_at: iso(-5), completed_at: iso(-6), video_provider: "did", provider_voice_id: VOICE, provider_metadata: {} },
      { id: V_UNR, brokerage_id: B1, agent_id: A1, status: "completed", video_url: "file:///var/render/UNREACHABLE-local.mp4", thumbnail_url: null, compliance_status: "passed", approval_status: "approved", approved_at: iso(-5), completed_at: iso(-6), video_provider: "did", provider_voice_id: VOICE, provider_metadata: {} },
      { id: V_UNR2, brokerage_id: B1, agent_id: A1, status: "completed", video_url: "https://10.0.0.7/UNREACHABLE-private.mp4", thumbnail_url: null, compliance_status: "passed", approval_status: "approved", approved_at: iso(-5), completed_at: iso(-6), video_provider: "did", provider_voice_id: VOICE, provider_metadata: {} },
      // DG-02: approved, current, reachable — playable by the seller in every way EXCEPT the agent's own grant for this reach.
      { id: V_TWG, brokerage_id: B1, agent_id: A1, status: "completed", video_url: "https://bucket.test/TWIN-WITHDRAWN.mp4", thumbnail_url: null, compliance_status: "passed", approval_status: "approved", approved_at: iso(-5), completed_at: iso(-6), video_provider: "did", provider_voice_id: VOICE_GONE, provider_metadata: {} },
      { id: V_TWN, brokerage_id: B1, agent_id: A1, status: "completed", video_url: "https://bucket.test/TWIN-NO-EMAIL.mp4", thumbnail_url: null, compliance_status: "passed", approval_status: "approved", approved_at: iso(-5), completed_at: iso(-6), video_provider: "did", provider_voice_id: VOICE_NARROW, provider_metadata: {} },
    ],
    agent_voice_profiles: [{ agent_id: A1, elevenlabs_voice_id: VOICE }],
    agent_voice_consents: [],
    remotion_composition_renders: [{ id: u("8", 1), brokerage_id: B1, agent_user_id: U_AGENT, entity_type: "listing_presentation", entity_id: P_NARR, composition_id: "ListingSectionReel", render_status: "queued", input_props: { narrationScript: "You told us what matters most to you." } }],
    // P_NARR's seller (C1) has a CMA at THIS tenant and a NEWER one at another tenant (the unpinned-read hazard).
    cma_reports: [{ id: CMA_A, brokerage_id: B1, contact_id: C1, listing_id: L1, created_at: iso(-240) }, { id: CMA_B, brokerage_id: B2, contact_id: C1, created_at: iso(-2) }],
    cma_comparables: [
      { id: u("5", 1), cma_id: CMA_A, address: "1 Alpha Ln", sale_price: 612345, list_price: 619900, adjusted_price: 608777, price_per_sqft: 287, sale_date: iso(-24 * 80).slice(0, 10), days_on_market: 12, source_provider: "rentcast" },
      { id: u("5", 2), cma_id: CMA_A, address: "2 Alpha Ln", sale_price: 633210, list_price: 640000, adjusted_price: 629400, price_per_sqft: 291, sale_date: iso(-24 * 50).slice(0, 10), days_on_market: 21, source_provider: "rentcast" },
      { id: u("5", 3), cma_id: CMA_A, address: "3 Alpha Ln", sale_price: 598765, list_price: 605000, adjusted_price: 601234, price_per_sqft: 279, sale_date: iso(-24 * 20).slice(0, 10), days_on_market: 34, source_provider: "rentcast" },
      { id: u("5", 4), cma_id: CMA_B, address: "9 Foreign Rd", sale_price: 999111, list_price: 999222, adjusted_price: 999333, price_per_sqft: 444, sale_date: iso(-24 * 10).slice(0, 10), days_on_market: 5, source_provider: "rentcast" },
    ],
    seller_intakes: [], property_upgrades: [{ id: u("2", 1), brokerage_id: B1, listing_id: L1, upgrade_description: "New roof", estimated_cost: 18000, status: "completed", created_at: iso(-4000) },
      // ANOTHER tenant's row on the same listing id — the old direct reads (keyed by listing_id alone) would have shown it.
      { id: u("2", 2), brokerage_id: B2, listing_id: L1, upgrade_description: "Foreign deck", estimated_cost: 9000, status: "completed", created_at: iso(-3000) }],
    valuation_requests: [], home_value_estimates: [],
    presentation_sections: [], marketing_agent_actions: [], tasks: [], notifications: [], messages: [], email_tracking: [], agent_action_ledger: [], brokerage_settings: [],
  }, { uuidIds: true })
}

async function main() {
  console.log(`wave158-e guard — ROOT=${ROOT}`)
  G.__W158E.mem = world()
  const svc = () => G.__W158E.service()
  const SU = await tryLoad("lib/cma/seller-upgrades.ts")
  const drip = await tryLoad("lib/listing-presentation/section-drip.ts")
  const policy = await tryLoad("lib/listing-presentation/presell-policy.ts")
  const narr = await tryLoad("lib/listing-presentation/section-narration.ts")
  const orch = await tryLoad("lib/listing-presentation/section-narration-orchestrator.ts")
  const fh = await tryLoad("lib/compliance-rules/fair-housing-patterns.ts")

  // ═══ §A — T07 ═══════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("§A · T07 — ONE seller intake from every door, every answer with provenance, nothing pre-filled, cited in the CMA narrative")
  const chain = src("lib/workflow-orchestrator/chains/listing-appt-prep.ts")
  const DOORS: Array<[string, string]> = [
    ["app/actions/home-value.ts", "seller_self_booking"], ["app/actions/ai-calendar-management.ts", "agent_calendar"],
    ["app/actions/listing-lifecycle.ts", "listing_stage_pipeline"], ["lib/ai-isa/book-seller-appointment.ts", "ai_isa_seller_milestone"],
    ["lib/ai-isa/listing-appointment.ts", "ai_isa_confirmed_booking"], ["app/api/cron/listing-presentation-prep/route.ts", "cron_safety_net"],
  ]
  const doorHits = DOORS.map(([f, o]) => ({ f, o, ok: src(f).includes("fireListingAppointmentSetForBooking") && src(f).includes(`"${o}"`) }))
  check("T07 — every booking door found (seller self-booking, agent calendar, staff pipeline, AI ISA ×2, the cron safety net) calls THE one trigger with its origin (stripped source)", doorHits.every((d) => d.ok), doorHits.filter((d) => !d.ok))
  check("[control] the door scan is not blind — a door file that does not call the trigger is seen as such", !src("lib/cma/comp-types.ts").includes("fireListingAppointmentSetForBooking"))
  const core = chain.slice(chain.indexOf("async function fireListingAppointmentSetCore"))
  check("T07 (red at base) — the trigger opens the ONE intake for every resolved booking, BEFORE the reschedule / no-property branches, and returns it on the result",
    core.includes("openSellerIntakeForBooking(") && core.indexOf("openSellerIntakeForBooking(") < core.indexOf("notifyAgentPrepNeedsProperty") && /r\.intake\s*=/.test(chain), { at: core.indexOf("openSellerIntakeForBooking("), np: core.indexOf("notifyAgentPrepNeedsProperty") })
  if (!SU || !fn(SU, "openSellerIntakeForBooking")) {
    check("T07 — the seller intake exists (lib/cma/seller-upgrades.ts openSellerIntakeForBooking; absent at base)", false)
  } else {
    try {
    const doorMap = ["seller_self_booking", "agent_calendar", "listing_stage_pipeline", "ai_isa_seller_milestone", "ai_isa_confirmed_booking", "cron_safety_net"].map((o) => SU.sellerIntakeDoorForOrigin(o))
    check("T07 — each origin maps to its door in the one vocabulary (an unknown origin is staff, never guessed to be the seller)",
      JSON.stringify(doorMap) === JSON.stringify(["seller_self_booking", "agent_calendar", "staff", "ai_isa", "ai_isa", "cron_safety_net"]) && SU.sellerIntakeDoorForOrigin("something_new") === "staff", doorMap)
    const o1 = await drive(() => SU.openSellerIntakeForBooking(svc(), { brokerageId: B1, contactId: C1, calendarEventId: E1, listingId: L1, agentUserId: U_AGENT, origin: "seller_self_booking", now: NOW }))
    const o2 = await drive(() => SU.openSellerIntakeForBooking(svc(), { brokerageId: B1, contactId: C1, calendarEventId: E2, listingId: L1, agentUserId: U_AGENT, origin: "ai_isa_confirmed_booking", now: at(1) }))
    const mine = T("seller_intakes").filter((r) => r.brokerage_id === B1 && r.contact_id === C1)
    check("T07 — two doors for the same seller → ONE intake (the second REUSES it and is recorded as a request; no second seller record, no second link)",
      o1.r?.status === "opened" && typeof o1.r?.sellerToken === "string" && o2.r?.status === "reused" && o2.r?.sellerToken === null && mine.length === 1 && mine[0].requests.length === 2 && mine[0].requests[1].door === "ai_isa", { o1: o1.r, o2: o2.r, rows: mine.length })
    check("T07 — NOTHING is pre-filled: the opened intake holds no answer, and only the token's hash is stored", JSON.stringify(mine[0]?.answers) === "{}" && mine[0]?.seller_token_hash !== o1.r?.sellerToken && /^[0-9a-f]{64}$/.test(String(mine[0]?.seller_token_hash)), mine[0])
    const oOther = await drive(() => SU.openSellerIntakeForBooking(svc(), { brokerageId: B2, contactId: C1, calendarEventId: null, listingId: null, agentUserId: null, origin: "agent_calendar", now: NOW }))
    check("T07 — tenant-pinned: the same contact id in another brokerage gets its own intake, never this one", oOther.r?.status === "opened" && T("seller_intakes").filter((r) => r.contact_id === C1).length === 2)
    const v = SU.validateSellerIntakeAnswers({ brokerage_id: B2, payee: "x", upgrades: [{ what: "Kitchen counters", when: "2021", cost: 12000 }], preferred_timing: "3-6_months" }, { now: NOW })
    check("T07 — a body cannot smuggle a tenant or payee: unknown keys are dropped and named", v.ok && v.dropped.includes("brokerage_id") && v.dropped.includes("payee") && !("brokerage_id" in v.answers) && Array.isArray(v.answers.upgrades), v)
    const token = o1.r?.sellerToken as string
    G.__W158E.firstToken = token
    const w1 = await drive(() => SU.recordSellerIntakeAnswers(svc(), { target: { sellerToken: token }, speaker: "agent", speakerUserId: U_AGENT, door: "seller_self_booking", answers: { upgrades: [{ what: "Kitchen counters", when: "2021", cost: 40000 }, { what: "New roof", when: "2019" }], preferred_timing: "3-6_months", home_strengths: "The big back yard and morning light" }, now: at(2) }))
    const row = () => T("seller_intakes").find((r) => r.id === mine[0].id)!
    check("T07 — a write through the seller's link is ALWAYS the seller's, whatever the caller claims (provenance: who, door, when)",
      w1.r?.ok === true && row().answers.upgrades.said_by === "seller" && row().answers.upgrades.said_by_user_id === null && row().answers.upgrades.door === "seller_self_booking" && row().answers.upgrades.at === iso(2), row().answers.upgrades)
    const w2 = await drive(() => SU.recordSellerIntakeAnswers(svc(), { target: { brokerageId: B1, intakeId: mine[0].id }, speaker: "agent", speakerUserId: U_AGENT, door: "agent_calendar", answers: { preferred_timing: "1-3_months" }, now: at(3) }))
    const pt = row().answers.preferred_timing
    check("T07 — an agent's edit is ATTRIBUTED (agent + user id) and the seller's own answer survives on its history", w2.r?.ok === true && pt.said_by === "agent" && pt.said_by_user_id === U_AGENT && pt.history?.[0]?.said_by === "seller" && pt.history?.[0]?.value === "3-6_months" && /correcting the seller/.test(SU.describeAnswerSource(pt)), pt)
    const w3 = await drive(() => SU.recordSellerIntakeAnswers(svc(), { target: { brokerageId: B1, intakeId: mine[0].id }, speaker: "seller", speakerUserId: U_AGENT, door: "staff", answers: { biggest_worry: "timing" }, now: at(3) }))
    check("T07 — an id-addressed write can never claim to be the seller", w3.r?.ok === true && row().answers.biggest_worry.said_by === "staff", row().answers.biggest_worry)
    const w4 = await drive(() => SU.recordSellerIntakeAnswers(svc(), { target: { brokerageId: B2, intakeId: mine[0].id }, speaker: "agent", speakerUserId: U_AGENT, door: "agent_calendar", answers: { biggest_worry: "x" } }))
    check("T07 (negative) — another tenant cannot write this seller's intake by id", w4.r?.ok === false && row().answers.biggest_worry.value === "timing", w4.r)
    const oC2 = await drive(() => SU.openSellerIntakeForBooking(svc(), { brokerageId: B1, contactId: C2, calendarEventId: E_SOLD, listingId: null, agentUserId: U_AGENT, origin: "agent_calendar", now: NOW }))
    const d = await drive(() => SU.deferSellerIntake(svc(), { target: { sellerToken: oC2.r?.sellerToken }, now: NOW }))
    check("T07 — \"I'll send this later\" is recorded as deferred (nothing assumed from the silence)", d.r?.ok === true && T("seller_intakes").find((r) => r.contact_id === C2)?.status === "deferred")
    const facts = await drive(() => SU.readSellerIntakeFacts({ brokerageId: B1, listingId: L1, contactId: C1 }, svc()))
    const f = facts.r
    check("T07 (coordinator 1) — THE ONE READ merges both stores (the listing's recorded upgrades + the intake), de-duplicated, each with its source",
      f?.upgrades?.length === 2 && f.upgrades.filter((x: Row) => /new roof/i.test(x.description)).length === 1 && f.upgrades.every((x: Row) => typeof x.source === "string" && x.source.length > 0) && f.upgradesBasis === "seller_upgrades", f?.upgrades)
    const lines: string[] = f ? SU.sellerStatedFactLines(f) : []
    const linesText = lines.join("\n")
    check("T07 — the CMA citations name each update as SELLER-STATED with its source and say no value is assigned", lines.length >= 2 && lines.every((l) => /Seller-stated/.test(l)) && /Kitchen counters/.test(linesText) && /no dollar value/.test(linesText), lines)
    check("T07 (negative) — no dollar figure: the seller's stated $40,000 and the listing's recorded 18,000 appear nowhere in the citations",
      !mentionsFigure(linesText, /40,?000/) && !mentionsFigure(linesText, /18,?000/) && !/\$\s?\d/.test(linesText), linesText)
    check("[control] the figure finder sees a figure in prose and is blind to minted ids", figureFinderControl() && mentionsFigure("kitchen $40,000", /40,?000/))
    const builder = src("lib/workflow/intelligence/listing-presentation-builder.ts")
    check("T07 — the presentation builder reads the ONE read and writes the seller-stated citations into the CMA narrative it stores (stripped source)",
      builder.includes("readSellerIntakeFacts(") && builder.includes("sellerStatedFactLines(") && /cma_narrative:\s*cmaNarrative/.test(builder), null)
    check("T07 — the chain's CMA is handed the seller's stated upgrades through the one read (stripped source)", /readSellerIntakeFacts\([\s\S]{0,400}features:\s*sellerFacts\.upgrades/.test(chain))
    const meet = src("lib/listing-presentation/meeting-kit.ts")
    console.log(`  · cross-lane (158H): meeting-kit.ts still reads property_upgrades directly: ${/from\("property_upgrades"\)/.test(meet) ? "YES — 158H should read readSellerIntakeFacts" : "no"}`)

    // ═══ §B — T08 ═════════════════════════════════════════════════════════════════════════════════════════════════════════
    section("§B · T08 — a seller with NO upgrades gets a genuinely different, useful plan (never the same text with a blank)")
    const stored = (value: unknown) => ({ value, said_by: "seller", said_by_user_id: null, door: "seller_self_booking", at: iso(0) })
    const withUps = SU.sellerPrepRecommendations(f, { now: NOW })
    const none = SU.sellerPrepRecommendations({ answers: { upgrades: stored([]), roof_year: stored(NOW.getUTCFullYear() - 18), hvac_year: stored(NOW.getUTCFullYear() - 13), repairs_needed: stored("a dripping tub faucet") }, upgrades: [], upgradesBasis: "no_upgrades" }, { now: NOW })
    const unasked = SU.sellerPrepRecommendations({ answers: null, upgrades: [], upgradesBasis: "not_answered" }, { now: NOW })
    const titles = (p: any) => new Set(p.items.map((i: Row) => i.title))
    const overlap = [...titles(withUps)].filter((t) => titles(none).has(t))
    check("T08 — three plans: named updates / said none / not asked — different bases and NO shared item between the upgrades and no-upgrades plans",
      withUps.basis === "seller_upgrades" && none.basis === "no_upgrades" && unasked.basis === "not_answered" && overlap.length === 0, { withUps: [...titles(withUps)], none: [...titles(none)] })
    check("T08 — the no-upgrades plan is built on what they DID tell us (roof age, heating/air age, the repair they named)",
      none.items.some((i: Row) => /roof is about 18 years/.test(i.title)) && none.items.some((i: Row) => /about 13 years/.test(i.title)) && none.items.some((i: Row) => /dripping tub faucet/.test(i.why)), none.items)
    check("T08 — the upgrades plan cites each update and never values it", withUps.items.some((i: Row) => /kitchen counters/i.test(i.title)) && !withUps.items.some((i: Row) => /\$\s?\d|adds|increase/i.test(`${i.title} ${i.why}`)), withUps.items)
    check("T08 — not asked yet → the one question that changes the plan, nothing assumed", unasked.items.length >= 1 && /Tell us about any updates/.test(unasked.items[0].title), unasked.items)
    } catch (e) { check("§A/§B ran to the end without throwing", false, (e as Error).message) }
  }

  // ═══ §C — T09 ═══════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("§C · T09 — the seven-full-day series: spaced chapters, no invented value, them-first, narrated only under live consent")
  if (!drip) check("T09 — section-drip loads", false)
  else {
    try {
    const prep = { basis: "seller_upgrades", items: [{ title: "Gather the paperwork for your kitchen counters", why: "Your $40,000 kitchen, shown as you described it", basis: "your update" }] }
    const plan = drip.planPresentationSections({ presentationId: P_OK, brokerageId: B1, contactId: C4, appointmentAt: iso(8 * 24), now: NOW, sellerPrep: prep })
    // WAVE 159 (round Y, lane Y1B — G159-N05, owner 2026-12-09 "one chapter about every other day"). This read "7 chapters, ALL
    // scheduled" — seven messages in eight days. Held now, no weaker: all seven sections price-withheld; the scheduled ones (the
    // chapter messages) strictly spaced on ALTERNATE days (≥ 2 days apart), every one before the meeting's buffer; every other
    // section carried inside a scheduled chapter that names it — the whole series still reaches the seller.
    const schedRows = plan.filter((s: Row) => s.status === "scheduled")
    const times = schedRows.map((s: Row) => Date.parse(s.scheduled_for))
    const leadsT09 = new Map<string, string[]>(schedRows.map((s: Row) => [s.section_key, (s.body?.plan?.chapter?.covers ?? []) as string[]]))
    check("T09 — 7 sections, every one price-withheld: chapter messages strictly spaced on alternate days before the meeting's buffer, the rest carried inside them",
      plan.length === 7 && plan.every((s: Row) => s.price_withheld === true && (s.status === "scheduled" || (s.body?.plan?.state === "carried_in_chapter" && (leadsT09.get(s.body?.plan?.chapter?.lead_key) ?? []).includes(s.section_key))))
        && times.length >= 3 && times.every((t: number, i: number) => i === 0 || t - times[i - 1] >= 2 * 86_400_000 - 2 * 3_600_000) && times.every((t: number) => t <= at(8 * 24 - 12).getTime()), plan.map((s: Row) => [s.section_key, s.status]))
    const cma = plan.find((s: Row) => s.section_key === "cma")
    check("T09 — the old CMA touch is the SELLER-PREP chapter (market-only, built on their answers) and its copy carries no figure",
      cma?.title === "Getting Your Home Ready" && cma?.body?.chapter === "seller_prep" && cma?.body?.market_only === true && cma?.body?.seller_prep?.items?.length === 1 && !mentionsFigure(JSON.stringify(cma.body), /40,?000/), cma?.body)
    check("T09 (coordinator 4) — a price-rationale chapter never rides the presell; seller prep does",
      drip.isPresellChapterFocusAllowed({ focus: "pricing_strategy" }) === false && drip.isPresellChapterFocusAllowed({ title: "How I'll Price Your Home" }) === false && drip.isPresellChapterFocusAllowed({ focus: "seller_prep", title: "Getting Your Home Ready" }) === true)
    const attachSrc = src("lib/listing-presentation/section-drip.ts")
    check("T09 — a price reel produced anyway is NOT attached to any touch (stripped source: attach filters through the same rule)", /export async function attachChapterReelsToSections[\s\S]{0,1600}isPresellChapterFocusAllowed\(/.test(attachSrc))
    const chainSrc = src("lib/workflow-orchestrator/chains/listing-appt-prep.ts")
    check("T09 — the chain never RENDERS a price chapter (generation filters through the rule; default chapters carry seller_prep, not pricing_strategy)",
      /generate_chapter_videos[\s\S]{0,1200}isPresellChapterFocusAllowed/.test(chainSrc) && /DEFAULT_CHAPTERS\s*=\s*\[[\s\S]{0,400}seller_prep/.test(chainSrc) && !/DEFAULT_CHAPTERS\s*=\s*\[[\s\S]{0,400}pricing_strategy/.test(chainSrc))
    const email = drip.composeSectionEmail({ agentName: "Dana Reyes", brokerageName: "Harbour & Co.", propertyAddress: "742 Evergreen Ter", sectionTitle: "Getting Your Home Ready", step: 6, totalSteps: 7, portalUrl: "https://app.test/p", reel: null, sellerPrep: { basis: "seller_upgrades", items: prep.items } })
    check("T09 — the seller-prep e-mail says it is built on what THEY told us, and carries no figure", /Built on what you told us/.test(email.html) && /kitchen counters/.test(email.text) && !mentionsFigure(email.html + email.text, /40,?000/), email.text.slice(0, 400))
    const email0 = drip.composeSectionEmail({ agentName: "Dana Reyes", brokerageName: "Harbour & Co.", propertyAddress: "742 Evergreen Ter", sectionTitle: "Getting Your Home Ready", step: 6, totalSteps: 7, portalUrl: "https://app.test/p", reel: null })
    check("[control] without seller prep the e-mail adds no such block (the block is the seller's, not boilerplate)", !/Built on what you told us/.test(email0.html))
    } catch (e) { check("§C plan ran to the end without throwing", false, (e as Error).message) }
  }
  if (!narr || !fn(narr, "buildSectionNarrationScript")) check("T09 — section narration loads", false)
  else {
    try {
    const seller = { strengths: "the big back yard and morning light", worry: "selling before we find the next place", goal: "a calm, quick sale", timing: "3-6_months", nextHome: "not_yet", upgrades: ["Kitchen counters ($40,000)", "New roof"] }
    const keys = ["intro", "credibility", "marketing", "market", "cma", "process", "closing"]
    const scripts = keys.map((k) => narr.buildSectionNarrationScript({ sectionKey: k, brokerageName: "Harbour & Co.", agentName: "Dana Reyes", areaName: "Austin", seller }))
    const usesTheirs = scripts.map((s: Row) => /You told us|You mentioned|You're thinking|Since you're thinking|You've already|what you told us/.test(s.script))
    check("T09 / coordinator 3 — EVERY chapter opens with something this seller told us (them first)", usesTheirs.every(Boolean), keys.filter((_, i) => !usesTheirs[i]))
    check("T09 — the seller's own dollar figure is never spoken, and the seller-prep chapter names their upgrades", !scripts.some((s: Row) => mentionsFigure(s.script, /40,?000/)) && /Kitchen counters/.test(scripts[4].script), scripts[4].script)
    const flagged = "a safe neighborhood, perfect for young families"
    const fhSees = fh ? fh.detectFairHousingViolations(flagged).length > 0 : false
    const mk = narr.buildSectionNarrationScript({ sectionKey: "marketing", brokerageName: "Harbour & Co.", agentName: "Dana Reyes", seller: { strengths: flagged } })
    check("T09 (negative) — seller words that trip the fair-housing patterns are dropped, never spoken in the agent's voice", fhSees && !/safe neighborhood|young families/i.test(mk.script), { fhSees, script: mk.script })
    const plain = narr.buildSectionNarrationScript({ sectionKey: "credibility", brokerageName: "Harbour & Co.", agentName: "Dana Reyes" })
    check("[control] with nothing from the seller, the chapter falls back to the standing copy (it does not invent a seller fact)", !/You told us|You mentioned/.test(plain.script) && plain.script.length > 0)
    } catch (e) { check("§C narration ran to the end without throwing", false, (e as Error).message) }
  }
  if (!orch || !fn(orch, "narratePresentationSections")) check("T09 — the narration orchestrator loads", false)
  else {
    try {
    G.__W158E.voiceovers = 0
    const n0 = await drive(() => orch.narratePresentationSections(P_NARR, svc()))
    check("T09 (negative, red at base) — NO live voice consent → the agent's cloned voice is never synthesized and the refusal is said",
      G.__W158E.voiceovers === 0 && n0.r?.hasVoiceClone === false && (n0.r?.refusals ?? []).some((x: Row) => x.step === "voice_consent"), n0.r ?? n0.threw)
    // m1125: a consent names its consenter (NOT NULL); a row with none is staff evidence, never a grant (Wave 159 Y8, m1406).
    T("agent_voice_consents").push({ id: u("7", 1), elevenlabs_voice_id: VOICE, consent_version: "v1", consented_by_user_id: U_AGENT, revoked_at: null })
    const n1 = await drive(() => orch.narratePresentationSections(P_NARR, svc()))
    check("T09 (positive control) — with live consent the same presentation is narrated in the agent's voice (the gate can say yes)", G.__W158E.voiceovers === 1 && n1.r?.hasVoiceClone === true, n1.r ?? n1.threw)
    T("agent_voice_consents")[0].revoked_at = iso(-1)
    G.__W158E.voiceovers = 0
    await drive(() => orch.narratePresentationSections(P_NARR, svc()))
    check("T09 — a WITHDRAWN consent is honoured by the very next narration", G.__W158E.voiceovers === 0)
    } catch (e) { check("§C consent ran to the end without throwing", false, (e as Error).message) }
  }

  // ═══ §D — T10 ═══════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("§D · T10 — a reschedule re-plans ONLY the unsent touches")
  if (drip) {
    try {
    await drive(() => drip.materializePresentationSections(P_RES, svc()))
    const secs = () => T("presentation_sections").filter((s) => s.presentation_id === P_RES).sort((a, b) => a.section_order - b.section_order)
    const first = secs()[0]
    if (first) { first.status = "delivered"; first.delivered_at = iso(-1); first.body = { ...first.body, email_delivery: { ok: true, message_id: "sg-keep" } } }
    const before = secs().map((s) => s.scheduled_for)
    const rp = await drive(() => drip.replanOutstandingSections(P_RES, iso(10 * 24), svc(), { now: NOW }))
    const after = secs()
    // WAVE 159 (round Y, lane Y1B — G159-N05). "Moved" was read as "every unsent row's time CHANGED". Chapters now go on alternate
    // days counted back from the appointment, so a two-day reschedule lands some chapters on the very same calendar days — a
    // correct re-plan that the old proxy called a failure. The rule asserted now, no weaker: every unsent row carries a chapter OF
    // THE NEW RUNWAY (named on the row, and the scheduled ones at that chapter's time), and the series now reaches past the OLD
    // appointment (it counts down to the new date).
    const newChapters = ((rp.r?.runway?.chapters ?? []) as Row[])
    const onNewRunway = after.slice(1).every((s) => {
      const c = s.body?.plan?.chapter
      const ch = newChapters.find((x) => x.at === c?.at && (x.covers as string[]).includes(s.section_key))
      return !!ch && (s.status === "scheduled" ? s.scheduled_for === ch.at : s.status === "pending" && s.body?.plan?.state === "carried_in_chapter")
    })
    const lastSched = Math.max(...after.slice(1).filter((s) => s.status === "scheduled").map((s) => Date.parse(s.scheduled_for)))
    check("T10 — the sent touch keeps its row, date and receipt exactly; the six unsent touches move onto the new runway",
      rp.r?.ok === true && rp.r.replanned === 6 && after[0].status === "delivered" && after[0].scheduled_for === before[0] && after[0].body?.email_delivery?.message_id === "sg-keep" && onNewRunway && lastSched > Date.parse(iso(192)), { rp: rp.r ?? rp.threw, onNewRunway, lastSched: new Date(lastSched).toISOString() })

    // ── SECOND FOLLOW-UP: T10 driven through the send side ──────────────────────────────────────────────────────────────
    // (1) a touch already SENT is never sent again — the classic sent row (status delivered) AND a row whose receipt says it was
    //     sent while its status still reads 'scheduled' (a status write that did not land). Re-planned, then every row of the
    //     programme is made due and one tick runs: neither sent row may reach the seller again; the unsent rows may.
    await drive(() => drip.materializePresentationSections(P_T10S, svc()))
    const sS = () => T("presentation_sections").filter((s) => s.presentation_id === P_T10S).sort((a, b) => a.section_order - b.section_order)
    const [s0, s1] = sS()
    if (s0) Object.assign(s0, { status: "delivered", delivered_at: iso(-30), body: { ...s0.body, email_delivery: { ok: true, message_id: "sg-sent-0", attempted_at: iso(-30) } } })
    // WAVE 159 (Y1B): the second section now rides INSIDE the first chapter ('pending', carried) — so the fixture states what this
    // case is about explicitly: its status still reads 'scheduled' (a plan state the sender releases) while its receipt says sent.
    if (s1) Object.assign(s1, { status: "scheduled", body: { ...s1.body, plan: { ...(s1.body?.plan ?? {}), state: "scheduled" }, email_delivery: { ok: true, message_id: "sg-sent-1", attempted_at: iso(-20) } } })
    const rpS = await drive(() => drip.replanOutstandingSections(P_T10S, iso(10 * 24), svc(), { now: NOW }))
    const s1After = sS()[1]
    T("listing_presentations").find((p) => p.id === P_T10S)!.delivery_approved_at = iso(-1)
    for (const s of sS()) s.scheduled_for = iso(-1)
    const sendsBefore = G.__W158E.sends.length
    const tS = await drive(() => drip.deliverDueSections({ probeFetch: SIMULATED_PLAYBACK, now: NOW, decide: deliverAll }, svc()))
    const tSends1 = G.__W158E.sends.slice(sendsBefore).filter((m: Row) => m.metadata?.presentation_id === P_T10S)
    // WAVE 159 (Y1B — G159-N05 "never more than one chapter message per seller per day"): this seller (C1) already received a part
    // TODAY on another presentation (P_RES's delivered touch), so today's tick may send them nothing more. The same programme is
    // therefore also ticked on the seller's NEXT day: the unsent touches must go then — one, never the sent ones.
    const sendsMid = G.__W158E.sends.length
    // THE SELLER'S NEXT DAY, INSIDE ITS SEND WINDOW — derived from the rule, never NOW + 24h. No zone is on file for this seller, so
    // their day is the UTC day (nextSendDayIfAlreadySent) and the held parts move to that day's window opening (08:00). NOW + 24h
    // is only past that opening when NOW is at or after 08:00 UTC: measured 2026-12-10 at 01:00Z, the held parts correctly waited
    // for 08:00Z the next day, and a tick at 01:00Z the next day found them not yet due and read it as "not sent". Noon of the next
    // UTC day is inside the window at every hour of the run.
    const nextSellerDay = new Date(Date.UTC(NOW.getUTCFullYear(), NOW.getUTCMonth(), NOW.getUTCDate() + 1, 12))
    const tS2 = await drive(() => drip.deliverDueSections({ probeFetch: SIMULATED_PLAYBACK, now: nextSellerDay, decide: deliverAll }, svc()))
    const tSends2 = G.__W158E.sends.slice(sendsMid).filter((m: Row) => m.metadata?.presentation_id === P_T10S)
    const tSends = [...tSends1, ...tSends2]
    const resent = tSends.filter((m: Row) => m.metadata?.section_key === s0?.section_key || m.metadata?.section_key === s1?.section_key)
    check("T10 NEGATIVE (red at base) — on a reschedule a touch already SENT is never sent again: neither the delivered touch nor the touch whose receipt says sent (status still 'scheduled') is re-planned or re-sent",
      !!s0 && !!s1 && rpS.r?.ok === true && resent.length === 0 && s1After?.body?.email_delivery?.message_id === "sg-sent-1", { resent: resent.map((m: Row) => m.metadata?.section_key), rp: rpS.r ?? rpS.threw, tick: tS.r ?? tS.threw })
    check("T10 POSITIVE — the programme's unsent touches DO go (the rule is not a blanket stop; the finder sees a send) — at most one a day: today's tick sends one or says the seller already had today's (held, counted), the next day's sends one",
      tSends.length >= 1 && tSends1.length <= 1 && tSends2.length === 1 && (tSends1.length === 1 || (tS.r?.heldDailyCap ?? 0) >= 1) && tSends.every((m: Row) => m.metadata?.section_key !== s0?.section_key && m.metadata?.section_key !== s1?.section_key),
      { today: tSends1.map((m: Row) => m.metadata?.section_key), nextDay: tSends2.map((m: Row) => m.metadata?.section_key), tick: tS.r ?? tS.threw, tick2: tS2.r ?? tS2.threw })
    check("[control] the re-send finder sees a re-send: a sends list carrying the sent touch's key is flagged",
      [{ metadata: { presentation_id: P_T10S, section_key: s0?.section_key } }].filter((m: Row) => m.metadata?.section_key === s0?.section_key).length === 1)

    // (2) a CANCELLED appointment's and (3) an OPTED-OUT seller's touches are not re-planned (withdrawn, said, the date not moved).
    await drive(() => drip.materializePresentationSections(P_T10C, svc()))
    await drive(() => drip.materializePresentationSections(P_T10O, svc()))
    T("calendar_events").find((e) => e.id === E_T10C)!.status = "cancelled"
    T("contacts").find((c) => c.id === C8)!.email_opt_out = true
    const apptBefore = (p: string) => T("listing_presentations").find((x) => x.id === p)?.appointment_at
    const aC = apptBefore(P_T10C), aO = apptBefore(P_T10O)
    const rC = await drive(() => drip.replanOutstandingSections(P_T10C, iso(10 * 24), svc(), { now: NOW }))
    const rO = await drive(() => drip.replanOutstandingSections(P_T10O, iso(10 * 24), svc(), { now: NOW }))
    const rowsOf = (p: string) => T("presentation_sections").filter((s) => s.presentation_id === p)
    check("T10 NEGATIVE (red at base) — a CANCELLED appointment's touches are not re-planned: nothing re-planned, nothing left scheduled, each withdrawn with the reason, the date not moved",
      rC.r?.ok === true && rC.r.replanned === 0 && rC.r.stopped === "appointment_cancelled" && rowsOf(P_T10C).length === 7 && rowsOf(P_T10C).every((s) => s.status === "pending" && s.body?.plan?.state === "withdrawn_cancelled" && s.body?.plan?.reason === "appointment_cancelled") && apptBefore(P_T10C) === aC, rC.r ?? rC.threw)
    check("T10 NEGATIVE (red at base) — an OPTED-OUT seller's touches are not re-planned: nothing re-planned, nothing left scheduled, each withdrawn with the reason",
      rO.r?.ok === true && rO.r.replanned === 0 && rO.r.stopped === "contact_opted_out" && rowsOf(P_T10O).length === 7 && rowsOf(P_T10O).every((s) => s.status === "pending" && s.body?.plan?.reason === "contact_opted_out") && apptBefore(P_T10O) === aO, rO.r ?? rO.threw)
    check("T10 POSITIVE — a live booking with a consenting seller IS re-planned (the stop needs positive evidence; same function, same tick of time)",
      rp.r?.ok === true && rp.r.replanned === 6 && !rp.r.stopped)
    } catch (e) { check("§D ran to the end without throwing", false, (e as Error).message) }
  }

  // ═══ §E — T11 ═══════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("§E · T11 — short notice: a compressed substitute ONLY after the agent's recorded acknowledgement")
  if (drip && fn(drip, "shortNoticeAcknowledgedFromPolicy")) {
    try {
    const ack = drip.shortNoticeAcknowledgedFromPolicy
    check("T11 — the acknowledgement is read from the door's stamp: standard → yes; short notice with the agent's acknowledgement → yes; without → no; none → no",
      ack({ mode: "standard", full_programme_available: true }) === true && ack({ mode: "short_notice", short_notice: { acknowledged_by_user_id: U_AGENT } }) === true && ack({ mode: "short_notice" }) === false && ack({ mode: "short_notice_unacknowledged" }) === false && ack(null) === false)
    const p0 = drip.planPresentationSections({ presentationId: P_SHORT, brokerageId: B1, appointmentAt: iso(48), now: NOW, shortNoticeAcknowledged: false })
    const p1 = drip.planPresentationSections({ presentationId: P_SHORT, brokerageId: B1, appointmentAt: iso(48), now: NOW, shortNoticeAcknowledged: true })
    check("T11 (negative, red at base) — unacknowledged short notice: NO touch is scheduled; every one waits, saying why", p0.every((s: Row) => s.status === "pending" && s.body?.plan?.state === drip.AWAITING_SHORT_NOTICE_ACK), p0.map((s: Row) => s.body?.plan?.state))
    check("T11 (positive) — acknowledged: an honest compressed series (fewer touches, the rest not in runway, never a full programme)",
      p1.some((s: Row) => s.status === "scheduled") && p1.some((s: Row) => s.status === "pending") && p1.every((s: Row) => s.body?.plan?.programme === "condensed"), p1.map((s: Row) => s.status))
    await drive(() => drip.materializePresentationSections(P_SHORT, svc()))
    await drive(() => drip.materializePresentationSections(P_ACK, svc()))
    const sh = T("presentation_sections").filter((s) => s.presentation_id === P_SHORT), ak = T("presentation_sections").filter((s) => s.presentation_id === P_ACK)
    check("T11 — driven: the booking with no recorded acknowledgement materializes nothing sendable; the acknowledged booking materializes its compressed series",
      sh.length === 7 && sh.every((s) => s.status === "pending") && ak.some((s) => s.status === "scheduled"), { sh: sh.map((s) => s.status), ak: ak.map((s) => s.status) })
    } catch (e) { check("§E ran to the end without throwing", false, (e as Error).message) }
  } else check("T11 — the short-notice acknowledgement rule exists (absent at base)", false)

  // ═══ §F — T12 ═══════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("§F · T12 — a decided meeting or a signed / live / closed / cancelled listing receives no stale presell touch")
  if (drip && fn(drip, "presellListingStop")) {
    const s = drip.presellListingStop
    check("T12 — listing status → stop: sold / cancelled / withdrawn / expired / off_market close it; listing_signed is signed; active / coming_soon / pending are live; draft goes; an unknown status stops (fail closed)",
      ["sold", "cancelled", "withdrawn", "expired", "off_market"].every((x) => s(x) === "listing_closed_or_cancelled") && s("listing_signed") === "listing_agreement_signed" && ["active", "coming_soon", "pending"].every((x) => s(x) === "listing_already_live") && s("draft") === null && s(null) === null && /unknown/.test(String(s("archived_new"))))
    check("T12 — the recorded meeting decision is read in both shapes", drip.presellMeetingOutcome({ meeting_outcome: { decision: "not_selling" } }) === "not_selling" && drip.presellMeetingOutcome({ meeting_outcome: "listing_agreement_signed" }) === "listing_agreement_signed" && drip.presellMeetingOutcome({}) === null)
  } else check("T12 — the listing/decision stop exists (absent at base)", false)
  if (drip) {
    try {
    for (const p of [P_SOLD, P_DEC, P_OK, P_STALE]) await drive(() => drip.materializePresentationSections(p, svc()))
    for (const p of T("listing_presentations")) if ([P_SOLD, P_DEC, P_OK, P_STALE].includes(p.id)) p.delivery_approved_at = iso(-1)
    // Every row except the first touch of each is pushed out of this tick, so each presentation has exactly ONE due touch.
    for (const sRow of T("presentation_sections")) if ([P_SOLD, P_DEC, P_OK, P_STALE].includes(sRow.presentation_id)) sRow.scheduled_for = sRow.section_order === 0 ? iso(-1) : iso(500)
    const intro = (p: string) => T("presentation_sections").find((s) => s.presentation_id === p && s.section_order === 0)!
    intro(P_OK).body = { ...intro(P_OK).body, chapter_video: { ai_video_project_id: V_OK, chapter_index: 0, chapter_title: "Meet Dana" } }
    intro(P_STALE).body = { ...intro(P_STALE).body, chapter_video: { ai_video_project_id: V_STALE, chapter_index: 0, chapter_title: "Meet Dana" } }
    // The chapter videos speak in the agent's clone: from here on its owner has a LIVE twin grant covering this reach (DG-02).
    seedTwinGrant(VOICE, { revokedAt: null, channels: TWIN_CHANNELS })
    G.__W158E.sends = []
    const tick = await drive(() => drip.deliverDueSections({ probeFetch: SIMULATED_PLAYBACK, now: NOW, decide: deliverAll }, svc()))
    const to = (c: number) => G.__W158E.sends.filter((m: Row) => m.to === `seller${c}@home.test`)
    check("T12 (negative, red at base) — the SOLD listing's seller receives nothing, and its outstanding touches are withdrawn with the reason",
      to(2).length === 0 && T("presentation_sections").filter((x) => x.presentation_id === P_SOLD).every((x) => x.status !== "delivered") && T("presentation_sections").some((x) => x.presentation_id === P_SOLD && /listing_closed_or_cancelled/.test(JSON.stringify(x.body?.plan ?? {}))), { sends: to(2).length, tick: tick.r ?? tick.threw })
    check("T12 (negative, red at base) — a seller who chose another agent receives nothing more", to(3).length === 0)
    check("T12 (positive control) — the draft listing's seller DOES receive the due touch (the stop is not a blanket refusal)", to(4).length === 1, { sends: G.__W158E.sends.map((m: Row) => m.to), tick: tick.r ?? tick.threw })

    // ═══ §G — T13 ═════════════════════════════════════════════════════════════════════════════════════════════════════════
    section("§G · T13 — no false \"video sent\"; the receipt names the verified URL; approval binds the EXACT revision; consent at send")
    const okRec = intro(P_OK).body?.email_delivery?.video
    check("T13 (positive) — the approved revision rides the touch and the receipt names the exact URL the resolver verified playable",
      okRec?.state === "reel_sent" && okRec?.verified_playable === true && okRec?.url === "https://bucket.test/approved-revision.mp4" && String(to(4)[0]?.html ?? "").includes("approved-revision.mp4"), okRec)
    const staleRec = intro(P_STALE).body?.email_delivery?.video
    check("T13 (negative, red at base) — a video RE-RENDERED after its approval is not sent on that approval; no video is claimed on the receipt",
      !String(to(5)[0]?.html ?? "").includes("RE-RENDERED") && staleRec?.state !== "reel_sent" && staleRec?.verified_playable !== true && !staleRec?.url, { staleRec, html: String(to(5)[0]?.html ?? "").slice(0, 200) })
    check("T13 — the agent is TOLD the touch went without its video", T("notifications").some((n) => n.user_id === U_AGENT && n.entity_id === P_STALE), T("notifications").map((n) => n.entity_id))
    } catch (e) { check("§F/§G drive ran to the end without throwing", false, (e as Error).message) }
  }
  if (policy && fn(policy, "decideArtifactRelease")) {
    try {
    const P = { ...policy.DEFAULT_PRESELL_POLICY }, PA = { ...policy.DEFAULT_PRESELL_POLICY, likeness: "autonomous_with_consent" }
    // Review 2026-12-11: a likeness artifact that records neither its voice nor its face cannot be judged against the twin grant —
    // refused before any read (the grant check would otherwise see "no clone" and no face, and pass a withdrawn grant).
    if (fn(policy, "readTwinGrantAtSend")) {
      let reads = 0
      const counting = { from: () => { reads++; throw new Error("must not read") } }
      const noIds = await policy.readTwinGrantAtSend(counting, { tenantId: B1, speakerUserId: U_AGENT, voiceId: null, likenessId: "  ", now: new Date("2026-12-11T12:00:00Z") })
      check("DG-02 NEGATIVE (review 2026-12-11) a likeness video recording no voice id and no face id is REFUSED at send, with its reason, before any grant read",
        noIds?.ok === false && /records no voice or face id/.test(noIds.reason) && reads === 0, { noIds, reads })
      const withVoice = await policy.readTwinGrantAtSend(counting, { tenantId: B1, speakerUserId: U_AGENT, voiceId: "el_voice_x", likenessId: null, now: new Date("2026-12-11T12:00:00Z") })
      check("DG-02 [control] with a voice id recorded the grant IS read (the unreadable read here refuses, fail closed)", withVoice?.ok === false && reads > 0 && /could not be checked|not cleared/.test(withVoice.reason), { withVoice, reads })
    } else check("DG-02 — presell-policy exports readTwinGrantAtSend", false)
    const d = policy.decideArtifactRelease
    check("T13 — release of the EXACT revision: an approval of an earlier render does not release a re-render; a current approval does",
      d({ likeness: true, approvalStatus: "approved", revisionCurrent: false, policy: P }).approved === false && d({ likeness: true, approvalStatus: "approved", revisionCurrent: true, policy: P }).approved === true && d({ likeness: true, reviewedInRelease: true, revisionCurrent: false, policy: P }).approved === false)
    check("T13 / gate-2 re-examined (red at base) — the tenant's autonomous likeness mode releases ONLY under consent read live at send: revoked, expired, missing, unreadable or unchecked → held",
      ["revoked", "expired", "missing", "unreadable", undefined].every((c) => d({ likeness: true, consentAtSend: c as never, policy: PA }).approved === false) && d({ likeness: true, consentAtSend: "live", policy: PA }).by === "tenant_policy")
    check("T13 — \"review pending — sends anyway\" re-examined: a flagged likeness nobody has seen is NOT released by tenant policy alone", d({ likeness: true, consentAtSend: "live", reviewPending: true, policy: PA }).approved === false)
    check("[control] a branded card with no cloned face or voice still rides the released programme", d({ likeness: false, policy: P }).approved === true)
    if (fn(policy, "readLikenessConsentAtSend")) {
      // m1125: a consent names its consenter (NOT NULL); a row with none is staff evidence, never a grant (Wave 159 Y8, m1406).
      const live = await policy.readLikenessConsentAtSend(memSupabase({ agent_voice_consents: [{ elevenlabs_voice_id: "v", consent_version: "v1", consented_by_user_id: U_AGENT, revoked_at: null }] }), "v")
      const gone = await policy.readLikenessConsentAtSend(memSupabase({ agent_voice_consents: [{ elevenlabs_voice_id: "v", consent_version: "v1", consented_by_user_id: U_AGENT, revoked_at: iso(-1) }] }), "v")
      const none = await policy.readLikenessConsentAtSend(memSupabase({}), null)
      const refused = await quiet(() => policy.readLikenessConsentAtSend(memSupabase({}, { refuse: { agent_voice_consents: "permission denied" } }), "v"))
      check("T13 — consent at send goes through THE gate (lib/did/voice-consent.ts): live / revoked / no voice → missing / a refused read → unreadable", live === "live" && gone === "revoked" && none === "missing" && refused === "unreadable", { live, gone, none, refused })
    } else check("T13 — consent is read at send (absent at base)", false)
    const dsrc = src("lib/listing-presentation/section-drip.ts")
    check("T13 — the drip hands the release decision the revision and the consent for BOTH candidates (chapter reel and section card; stripped source)",
      (dsrc.match(/decideArtifactRelease\(\{[^}]*revisionCurrent[^}]*consentAtSend/g) ?? []).length === 2 && !/from "@\/lib\/did|import\("@\/lib\/did/.test(dsrc))
    } catch (e) { check("§G policy ran to the end without throwing", false, (e as Error).message) }
  } else check("T13 — presell-policy loads", false)

  // ═══ §G2 — T13 (SECOND FOLLOW-UP): pending / failed / unreachable renders driven to the touch RECEIPT ═════════════════════
  section("§G2 · T13 — a render that is still pending, failed, or finished at an address no inbox can open never reads \"video sent\" on the receipt")
  if (drip) {
    try {
    const CASES: Array<{ p: string; c: number; v: string; marker: string; what: string }> = [
      { p: P_PEND, c: 9, v: V_PEND, marker: "PENDING-partial", what: "a render still PENDING (past its bounded wait)" },
      { p: P_FAIL, c: 10, v: V_FAIL, marker: "FAILED-render", what: "a FAILED render" },
      { p: P_UNR, c: 11, v: V_UNR, marker: "UNREACHABLE-local", what: "a finished render at an UNREACHABLE address (file:)" },
      { p: P_UNR2, c: 12, v: V_UNR2, marker: "UNREACHABLE-private", what: "a finished render at an UNREACHABLE address (a private host)" },
    ]
    // DG-02: the two twin-grant sellers ride the SAME tick and the same receipt writer as the render cases.
    const TWIN_CASES: Array<{ p: string; c: number; v: string; marker: string; what: string }> = [
      { p: P_TWG, c: 13, v: V_TWG, marker: "TWIN-WITHDRAWN", what: "the agent WITHDREW their twin grant after the video was approved" },
      { p: P_TWN, c: 14, v: V_TWN, marker: "TWIN-NO-EMAIL", what: "the agent's twin grant does not cover e-mail" },
    ]
    seedTwinGrant(VOICE_GONE, { revokedAt: iso(-1), channels: TWIN_CHANNELS })
    seedTwinGrant(VOICE_NARROW, { revokedAt: null, channels: TWIN_CHANNELS.filter((c) => c !== "email") })
    const ALL = [...CASES, ...TWIN_CASES]
    for (const k of ALL) await drive(() => drip.materializePresentationSections(k.p, svc()))
    for (const k of ALL) T("listing_presentations").find((p) => p.id === k.p)!.delivery_approved_at = iso(-1)
    // One due touch per presentation, due long enough ago that a pending render's bounded wait has passed (the touch is decided now).
    for (const sRow of T("presentation_sections")) if (ALL.some((k) => k.p === sRow.presentation_id)) sRow.scheduled_for = sRow.section_order === 0 ? iso(-5) : iso(500)
    const introOf = (p: string) => T("presentation_sections").find((s) => s.presentation_id === p && s.section_order === 0)!
    for (const k of ALL) introOf(k.p).body = { ...introOf(k.p).body, chapter_video: { ai_video_project_id: k.v, chapter_index: 0, chapter_title: "Meet Dana" } }
    const before13 = G.__W158E.sends.length
    const t13 = await drive(() => drip.deliverDueSections({ probeFetch: SIMULATED_PLAYBACK, now: NOW, decide: deliverAll }, svc()))
    const sent13 = G.__W158E.sends.slice(before13)
    for (const k of CASES) {
      const mail = sent13.filter((m: Row) => m.to === `seller${k.c}@home.test`)
      const rec = introOf(k.p).body?.email_delivery
      const body = `${mail[0]?.html ?? ""}\n${mail[0]?.text ?? ""}`
      check(`T13 NEGATIVE (${k.what}) — driven to the receipt: the touch went, and the receipt does NOT say a video was sent (no reel_sent, not verified playable, no URL) and the e-mail carries no link to it`,
        mail.length === 1 && rec?.ok === true && !!rec?.video && rec.video.state !== "reel_sent" && rec.video.verified_playable !== true && !rec.video.url && rec.reel === "none" && !body.includes(k.marker), { rec, sends: mail.length, tick: t13.r ?? t13.threw })
    }
    // DG-02 NEGATIVES: an approved, current, reachable video in the agent's clone, with no live grant for this reach — the touch
    // goes, the receipt names the grant, nothing claims a video, and NO approval task is raised (a person cannot release past it).
    const raisedFor = (rows: Row[], ref: string) => rows.some((t) => (t.tags ?? []).some((tag: string) => String(tag).includes(ref)))
    for (const k of TWIN_CASES) {
      const mail = sent13.filter((m: Row) => m.to === `seller${k.c}@home.test`)
      const rec = introOf(k.p).body?.email_delivery
      const body = `${mail[0]?.html ?? ""}\n${mail[0]?.text ?? ""}`
      check(`DG-02 NEGATIVE (${k.what}) — the touch went without the video: no reel_sent, not verified, no URL, no link in the e-mail, the receipt names the twin grant, and no approval was raised`,
        mail.length === 1 && rec?.ok === true && !!rec?.video && rec.video.state !== "reel_sent" && rec.video.verified_playable !== true && !rec.video.url
          && !body.includes(k.marker) && /digital twin|twin grant/.test(String(rec.video.reason ?? "")) && !raisedFor(T("tasks"), k.v),
        { rec: rec?.video, sends: mail.length, tasks: T("tasks").map((t) => t.tags), tick: t13.r ?? t13.threw })
    }
    try {
      const A = await tryLoad("lib/listing-presentation/presell-approvals.ts")
      const scratch = memSupabase({ tasks: [], agents: [{ id: A1, user_id: U_AGENT, brokerage_id: B1 }] }, { uuidIds: true })
      await quiet(() => A.ensurePresellApprovalTask(scratch, { brokerageId: B1, presentationId: P_TWG, contactId: C13, agentId: A1, agentUserId: U_AGENT, kind: "likeness_release", ref: V_TWG, deadlineIso: iso(24), proposedAt: iso(-1), now: NOW, title: "control", detail: "control" }))
      check("DG-02 [control] the approval-task finder DOES see a likeness_release task when one is raised for the same ref",
        raisedFor((scratch as MemClient).tables.tasks ?? [], V_TWG), (scratch as MemClient).tables.tasks)
    } catch (e) { check("DG-02 [control] the approval writer loads", false, (e as Error).message) }
    const okRec2 = T("presentation_sections").find((s) => s.presentation_id === P_OK && s.section_order === 0)?.body?.email_delivery?.video
    check("T13 POSITIVE — the approved, current, reachable revision IS sent and claimed: reel_sent, verified playable, the exact URL (same drip, same receipt writer)",
      okRec2?.state === "reel_sent" && okRec2?.verified_playable === true && okRec2?.url === "https://bucket.test/approved-revision.mp4", okRec2)
    if (fn(drip, "touchVideoUnreachableReason")) {
      const why = drip.touchVideoUnreachableReason
      const isRef = (v: string) => v.startsWith("docref://")
      check("T13 POSITIVE [control] — the address rule passes what an inbox CAN open (public https, a private stored reference granted a door at send) and names what it cannot",
        why("https://bucket.test/approved-revision.mp4", isRef) === null && why("docref://personal-videos/a/b.mp4", isRef) === null
          && ["", "   ", "file:///x.mp4", "videos/x.mp4", "s3://b/x.mp4", "https://localhost/x.mp4", "https://127.0.0.1/x.mp4", "https://192.168.1.4/x.mp4", "https://10.0.0.7/x.mp4", "https://render.internal/x.mp4", "https://cdn/x.mp4"].every((u2) => typeof why(u2, isRef) === "string"))
    } else check("T13 NEGATIVE — the touch's address rule exists (touchVideoUnreachableReason; absent at base)", false)
    } catch (e) { check("§G2 ran to the end without throwing", false, (e as Error).message) }
  } else check("T13 NEGATIVE — section-drip loads", false)

  // ═══ §I — FOLLOW-UP 2: THE VOICE-COMMAND DOOR ════════════════════════════════════════════════════════════════════════
  section("§I · FOLLOW-UP 2 — the voice-command booking door reaches THE one trigger (a real booking row, origin voice_command), no second trigger")
  const eng = src("app/actions/seller-listing/execution-engine.ts")
  const dStart = eng.indexOf("export async function scheduleListingAppointment")
  const doorFn = dStart < 0 ? "" : eng.slice(dStart, eng.indexOf("export async function", dStart + 10))
  check("FOLLOW-UP 2 (red at base) — the door calls fireListingAppointmentSetForBooking with origin \"voice_command\" and emits none of the four fake prep events (stripped source)",
    doorFn.includes("fireListingAppointmentSetForBooking(") && doorFn.includes('"voice_command"') && !/seller\.cma\.started|seller\.presentation\.(created|video_generated|drip_prepared)/.test(doorFn), { len: doorFn.length })
  check("[control] the door slice is the door (it holds the tenant gate) and the fake-event scan sees the event where it still is",
    doorFn.includes("authorizeListingAction(") && /seller\.cma\.started/.test(src("app/actions/cma-presentation/cma-generator.ts")))
  check("FOLLOW-UP 2 — no second trigger: the chain still exports exactly ONE booking trigger", (chain.match(/export async function fireListingAppointmentSet\w*/g) ?? []).length === 1)
  const ee = await tryLoad("app/actions/seller-listing/execution-engine.ts")
  if (!ee || !fn(ee, "scheduleListingAppointment")) check("FOLLOW-UP 2 — the voice door loads", false)
  else {
    try {
    G.__W158E.triggerCalls = []
    const evBefore = T("calendar_events").length
    const vr = await drive(() => ee.scheduleListingAppointment({ listingId: L1, appointmentDate: iso(10 * 24), brokerageId: B2 }))
    const row = T("calendar_events").slice(evBefore)[0]
    const call = G.__W158E.triggerCalls[0]
    check("FOLLOW-UP 2 (positive, red at base) — driven: the voice door writes ONE canonical listing_appointment booking in the SESSION's tenant (a body brokerage is ignored) and hands THAT row to the one trigger",
      vr.r?.success === true && T("calendar_events").length === evBefore + 1 && row?.event_type === "listing_appointment" && row?.brokerage_id === B1 && row?.entity_type === "listing" && row?.entity_id === L1 && row?.agent_user_id === U_AGENT
        && G.__W158E.triggerCalls.length === 1 && call?.calendarEventId === row?.id && call?.origin === "voice_command" && call?.expectedBrokerageId === B1 && call?.listingId === L1, { r: vr.r ?? vr.threw, row, call })
    check("FOLLOW-UP 2 — the booking carries the door's lead-time stamp and the listing points at it (appointment_event_id)",
      JSON.stringify(row?.metadata?.lead_time_policy ?? {}).includes("voice_command") && T("listings").find((l) => l.id === L1)?.appointment_event_id === row?.id, { meta: row?.metadata, listing: T("listings").find((l) => l.id === L1) })
    G.__W158E.triggerCalls = []
    const short = await drive(() => ee.scheduleListingAppointment({ listingId: L1, appointmentDate: iso(30) }))
    check("FOLLOW-UP 2 (negative) — a booking inside the seven-full-day minimum is refused by the ONE lead-time policy: no row, no trigger",
      short.r?.success === false && G.__W158E.triggerCalls.length === 0 && T("calendar_events").length === evBefore + 1, short.r ?? short.threw)
    if (SU && fn(SU, "openSellerIntakeForBooking")) {
      const vo = await drive(() => SU.openSellerIntakeForBooking(svc(), { brokerageId: B1, contactId: C5, calendarEventId: row?.id ?? null, listingId: L1, agentUserId: U_AGENT, origin: "voice_command", now: NOW }))
      const vRow = T("seller_intakes").find((r) => r.brokerage_id === B1 && r.contact_id === C5)
      check("FOLLOW-UP 2 — the origin the door hands the trigger opens the SAME intake through the ai_isa door (the trigger's own intake step, driven)",
        SU.sellerIntakeDoorForOrigin("voice_command") === "ai_isa" && ["opened", "reused"].includes(vo.r?.status) && vRow?.requests?.some((q: Row) => q.door === "ai_isa"), { r: vo.r, vRow })
    }
    } catch (e) { check("§I ran to the end without throwing", false, (e as Error).message) }
  }

  // ═══ §J — FOLLOW-UP 3: THE OTHER DIRECT READERS ══════════════════════════════════════════════════════════════════════
  section("§J · FOLLOW-UP 3 — seller-cma and the appraiser packet read the seller's upgrades through THE one read; nothing model-written reaches the appraiser")
  const fromPU = /\.from\(\s*["']property_upgrades["']\s*\)/
  const cmaSrc = src("app/actions/seller-cma.ts"), pktSrc = src("lib/kernel/appraiser-packet.ts")
  check("FOLLOW-UP 3 (red at base) — app/actions/seller-cma.ts and lib/kernel/appraiser-packet.ts no longer read property_upgrades directly; both go through readSellerIntakeFacts (stripped source)",
    !fromPU.test(cmaSrc) && !fromPU.test(pktSrc) && cmaSrc.includes("readSellerIntakeFacts(") && pktSrc.includes("readSellerIntakeFacts("), { cma: fromPU.test(cmaSrc), pkt: fromPU.test(pktSrc) })
  check("[control] the direct-read finder SEES the one read's own property_upgrades query (it is not blind)", fromPU.test(src("lib/cma/seller-upgrades.ts")))
  const gStart = pktSrc.indexOf("async function gatherSellerUpgrades"), gBody = gStart < 0 ? "" : pktSrc.slice(gStart, pktSrc.indexOf("\n}\n", gStart))
  const secStart = pktSrc.indexOf('heading: "Seller upgrades"'), secBody = secStart < 0 ? "" : pktSrc.slice(secStart, pktSrc.indexOf("sections.push", secStart))
  check("FOLLOW-UP 3 — §5: the packet's upgrade path calls no model, and its table holds only the one read's data (description, date, cost) labelled seller-stated with who stated it",
    gBody.length > 0 && !/generateAIText|generateText|generateObject|ai\/generate/.test(gBody) && /rows:\s*upgrades\.map\(\(u\) => \[u\.description, u\.dateLabel[^\]]*money\(u\.cost\), u\.source/.test(secBody) && /seller-stated/i.test(secBody), secBody.slice(0, 400))
  check("[control] the model-call scan sees a model call where the packet does make one (the agent's coaching note, never in the PDF)", /generateText\(|generateAIText/.test(pktSrc))
  const sc = await tryLoad("app/actions/seller-cma.ts")
  if (!sc || !fn(sc, "loadCMAReportById")) check("FOLLOW-UP 3 — seller-cma loads", false)
  else {
    try {
    const byId = await drive(() => sc.loadCMAReportById(CMA_A))
    const ups: Row[] = byId.r?.data?.propertyUpgrades ?? []
    check("FOLLOW-UP 3 (driven, red at base) — the CMA page shows the listing's recorded upgrade AND the seller's own intake answer, each with its source, and never another tenant's row",
      byId.r?.success === true && ups.some((x) => x.upgrade_description === "New roof" && /recorded on the listing/.test(String(x.source))) && ups.some((x) => /Kitchen counters/.test(x.upgrade_description) && /seller/i.test(String(x.source))) && !ups.some((x) => /Foreign/.test(x.upgrade_description)), { r: byId.r ?? byId.threw, ups })
    const page = await drive(() => sc.loadCMAPageData(L1))
    check("FOLLOW-UP 3 (driven) — the listing-scoped loader agrees with the by-id loader (one read, one answer)",
      JSON.stringify((page.r?.propertyUpgrades ?? []).map((x: Row) => x.upgrade_description)) === JSON.stringify(ups.map((x) => x.upgrade_description)) && ups.length > 0, { page: page.r?.propertyUpgrades ?? page.threw })
    } catch (e) { check("§J ran to the end without throwing", false, (e as Error).message) }
  }

  // ═══ §K — FOLLOW-UP 4: THE FAIR-HOUSING SCREEN ON SELLER WORDS ═══════════════════════════════════════════════════════
  section("§K · FOLLOW-UP 4 — the ONE fair-housing screen knows every Fair Housing Act class; seller words are stored as said and never repeated when they trip it")
  if (!fh || !fn(fh, "detectFairHousingViolations")) check("FOLLOW-UP 4 — the fair-housing screen loads", false)
  else {
    try {
    const flags = (t: string) => fh.detectFairHousingViolations(t).length > 0
    const CLASSES: Record<string, { pos: string[]; neg: string[] }> = {
      race:              { pos: ["close to a white neighborhood", "the street is mostly black"], neg: ["a white kitchen with a family room", "black granite counters in every area"] },
      color:             { pos: ["great for people of color", "light-skinned buyers love it"], neg: ["a colorful garden", "light-filled rooms all day"] },
      religion:          { pos: ["walk to church on Sunday", "in a Jewish neighborhood"], neg: ["a converted church loft", "near the Catholic university library"] },
      sex:               { pos: ["women only building", "ideal for a single man"], neg: ["his and hers closets", "ideal for a home office"] },
      familial_status:   { pos: ["a young couple without kids", "perfect for young families", "a child-free building", "ideal for newlyweds"], neg: ["three bedrooms near the park", "a fenced yard with room to play"] },
      national_origin:   { pos: ["an English-speaking neighborhood", "no immigrants please", "a Mexican neighborhood"], neg: ["a Mexican restaurant on the corner", "Italian marble floors throughout"] },
      disability:        { pos: ["able-bodied tenants preferred", "not suitable for the disabled", "no wheelchairs"], neg: ["a wheelchair ramp at the front door", "an accessible primary suite"] },
    }
    for (const [cls, ex] of Object.entries(CLASSES)) {
      const missed = ex.pos.filter((t) => !flags(t)), over = ex.neg.filter((t) => flags(t))
      check(`FOLLOW-UP 4 — ${cls}: every positive example is flagged and no lawful near-miss is (${ex.pos.length} + ${ex.neg.length})`, missed.length === 0 && over.length === 0, { missed, over })
    }
    check("FOLLOW-UP 4 (red at base) — the phrase the lane found missing is caught: \"a young couple without kids\" (familial status)", flags("a young couple without kids"))
    check("[control] the screen is still the ONE list (lib/compliance-rules/fair-housing-patterns.ts) — no second screen module beside it", !existsSync(join(ROOT, "lib/compliance-rules/protected-class-screen.ts")) && !existsSync(join(ROOT, "lib/listing-presentation/seller-words-screen.ts")) && src("lib/listing-presentation/section-narration.ts").includes("detectFairHousingViolations"))
    check("FOLLOW-UP 4 — every new pattern is self-describing (its own phrase trips it), so the catalogue's probes stay honest",
      (fh.FAIR_HOUSING_PATTERNS as Array<{ pattern: RegExp; phrase: string }>).every((p) => { p.pattern.lastIndex = 0; return p.phrase.match(p.pattern) !== null || !/without kids|young couple|newlyweds|white neighborhood|people of color|christian neighborhood|women only|english-speaking|able-bodied/.test(p.phrase) }))
    if (SU && fn(SU, "openSellerIntakeForBooking") && narr && fn(narr, "buildSectionNarrationScript")) {
      const said = "We're a young couple without kids and we love the morning light"
      const op = await drive(() => SU.openSellerIntakeForBooking(svc(), { brokerageId: B1, contactId: C3, calendarEventId: null, listingId: null, agentUserId: U_AGENT, origin: "seller_self_booking", now: NOW }))
      const rec = await drive(() => SU.recordSellerIntakeAnswers(svc(), { target: { sellerToken: op.r?.sellerToken }, speaker: "seller", speakerUserId: null, door: "seller_self_booking", answers: { home_strengths: said }, now: at(1) }))
      const stored = T("seller_intakes").find((r) => r.brokerage_id === B1 && r.contact_id === C3)?.answers?.home_strengths
      check("FOLLOW-UP 4 — the seller's own words are STORED as they said them (the screen does not edit the record)", rec.r?.ok === true && stored?.value === said && stored?.said_by === "seller", stored)
      const sc = narr.buildSectionNarrationScript({ sectionKey: "marketing", brokerageName: "Harbour & Co.", agentName: "Dana Reyes", seller: { strengths: said } })
      check("FOLLOW-UP 4 (negative, red at base) — our chapter never REPEATS them in the agent's voice once they trip the screen", !/young couple|without kids/i.test(sc.script), sc.script)
      const ok = narr.buildSectionNarrationScript({ sectionKey: "marketing", brokerageName: "Harbour & Co.", agentName: "Dana Reyes", seller: { strengths: "the morning light in the kitchen" } })
      check("[control] clean seller words ARE repeated (the screen is not a blanket mute)", /morning light/.test(ok.script), ok.script)
    }
    } catch (e) { check("§K ran to the end without throwing", false, (e as Error).message) }
  }

  // ═══ §H — FOLLOW-UP 1: THE PRE-MEETING REEL ═══════════════════════════════════════════════════════════════════════════
  section("§H · FOLLOW-UP 1 — the pre-meeting touch shows counts, sale DATES and days on market only; the priced reel is the meeting's")
  const render = await tryLoad("lib/listing-presentation/section-render.ts")
  check("[control] the figure finder SEES a figure in the data and is blind to the same digits inside an id or a timestamp", figureFinderControl())
  if (!render || !fn(render, "renderMeetingCmaReelForPresentation")) check("FOLLOW-UP 1 — the pre-meeting variant and the meeting's priced reel exist in section-render.ts (absent at base)", false)
  else {
    try {
    const PRICES: Array<string | RegExp> = [/612,?345/, /633,?210/, /598,?765/, /619,?900/, /608,?777/, /601,?234/, /629,?400/, /\b287\b/, /\b291\b/, /\b279\b/, /999,?111/]
    T("presentation_sections").push({ id: SEC_CMA, brokerage_id: B1, presentation_id: P_NARR, section_key: "cma", title: "Getting Your Home Ready", section_order: 4, status: "pending", render_id: null, body: {} })
    G.__W158E.reelCalls = []
    const before = T("remotion_composition_renders").length
    const r0 = await drive(() => render.renderSectionsForPresentation(P_NARR, svc()))
    const made = T("remotion_composition_renders").slice(before).find((x) => x.entity_id === P_NARR && x.input_props?.sectionKey === "cma")
    const json = JSON.stringify(made?.input_props ?? {})
    check("FOLLOW-UP 1 (red at base) — the pre-meeting `cma` touch renders as a ListingSectionReel attached to the section, and the priced CMAReel is NOT enqueued for it",
      made?.composition_id === "ListingSectionReel" && G.__W158E.reelCalls.length === 0 && T("presentation_sections").find((x) => x.id === SEC_CMA)?.render_id === made?.id, { r: r0.r ?? r0.threw, reelCalls: G.__W158E.reelCalls.length, made: made?.composition_id })
    check("FOLLOW-UP 1 (negative) — no sale price, list price, adjusted price or price-per-foot of any comparable reaches the pre-meeting render (mentionsFigure)",
      !!made && !PRICES.some((f) => mentionsFigure(json, f)) && !/Foreign/.test(json), PRICES.filter((f) => mentionsFigure(json, f)).map(String))
    const bl: string[] = made?.input_props?.bullets ?? []
    check("FOLLOW-UP 1 (positive) — it DOES show the count, the sale-date span and the typical days on market, from THIS tenant's CMA only",
      bl.some((b) => /^3 comparable homes sold near you between \w+ \d{4} and \w+ \d{4}\.$/.test(b)) && bl.some((b) => /about 21 days/.test(b)) && made?.input_props?.premeetingMarket?.comparableCount === 3, bl)
    check("FOLLOW-UP 1 — the pre-meeting read never SELECTS a price column (stripped source: the variant cannot leak what it does not read)",
      /async function premeetingMarketFacts[\s\S]{0,1400}\.from\("cma_comparables"\)\.select\("sale_date, days_on_market, source_provider"\)/.test(src("lib/listing-presentation/section-render.ts")))
    // [control] a seller with NO CMA at this tenant (C6 → P_SHORT): the same touch renders with no market line — never an invented count.
    T("presentation_sections").push({ id: u("4", 2), brokerage_id: B1, presentation_id: P_SHORT, section_key: "cma", title: "Getting Your Home Ready", section_order: 4, status: "pending", render_id: null, body: {} })
    const before2 = T("remotion_composition_renders").length
    await drive(() => render.renderSectionsForPresentation(P_SHORT, svc()))
    const none = T("remotion_composition_renders").slice(before2).find((x) => x.entity_id === P_SHORT && x.input_props?.sectionKey === "cma")
    check("[control] no CMA → the touch still renders, with no market line and no premeetingMarket (the variant never invents a count)",
      !!none && !(none.input_props?.bullets ?? []).some((b: string) => /comparable home/.test(b)) && none.input_props?.premeetingMarket === undefined, none?.input_props?.bullets)
    G.__W158E.reelCalls = []
    const m = await drive(() => render.renderMeetingCmaReelForPresentation(P_NARR, svc()))
    const comps: Row[] = G.__W158E.reelCalls[0]?.comparables ?? []
    check("FOLLOW-UP 1 (positive control) — the meeting's priced reel still carries the comparable prices (the same finder SEES them there), tenant A's comps only",
      m.r?.ok === true && G.__W158E.reelCalls.length === 1 && mentionsFigure(JSON.stringify(comps), /612,?345/) && comps.length === 3 && comps.every((c) => /Alpha/.test(String(c.address))), { r: m.r ?? m.threw, comps })
    check("FOLLOW-UP 1 — the meeting's priced reel is NOT attached to any presell touch", T("presentation_sections").every((x) => !String(x.render_id ?? "").startsWith("reel-")))
    } catch (e) { check("§H ran to the end without throwing", false, (e as Error).message) }
  }

  // ═══ §L — SECOND FOLLOW-UP: the agent's intake desk (the four unwired exports) and the seller's token door's evidence ═══════
  section("§L · SECOND FOLLOW-UP — the agent's seller-intake card is wired; a fresh link is gated, ledgered and refused honestly; the seller's own writes leave evidence")
  const panel = src("app/components/features/listing-appointment/listing-appt-copilot-panel.tsx")
  const copilot = src("app/actions/listing-appointment-copilot.ts")
  check("ITEM 1 (red at base) — the copilot panel renders the seller-intake card and the card calls all three desk actions (stripped source)",
    /<SellerIntakeDeskCard\b/.test(panel) && ["getSellerIntakeForAppointment(", "editSellerIntakeAnswers(", "issueSellerIntakeLink("].every((k) => panel.includes(k)) && /export async function issueSellerIntakeLink\b/.test(copilot) && /rotateSellerIntakeLink\(/.test(copilot))
  check("ITEM 1 — every state says what happened (loading / refused / nothing asked yet), and an answer not the seller's own is labelled as entered by the team",
    /Loading the seller/.test(panel) && /setState\("refused"\)/.test(panel) && /No questions have been sent to this seller yet/.test(panel) && /Entered by your team — not the seller's own words/.test(panel) && /Seller's own answer/.test(panel))
  check("[control] the wiring scan is not blind — a component that never calls the desk is seen as such", !src("app/components/home-value/ListingAppointmentCard.tsx").includes("issueSellerIntakeLink("))
  const seller = src("lib/cma/seller-upgrades.ts")
  check("ITEM 1 — loadSellerStatedUpgrades is gone as code (a tombstone names its survivor) and its refusal-logging is on the survivor (stripped source)",
    seller.length > 0 && !/function loadSellerStatedUpgrades\b/.test(seller) && /TOMBSTONE[\s\S]{0,400}loadSellerStatedUpgrades/.test(readFileSync(join(ROOT, "lib/cma/seller-upgrades.ts"), "utf8")) &&/for \(const u of sellerFacts\.unreadable\)/.test(chain))
  const cp = await tryLoad("app/actions/listing-appointment-copilot.ts")
  const SUx = SU
  if (!cp || !fn(cp, "issueSellerIntakeLink") || !SUx || !fn(SUx, "sellerIntakeScopeForToken")) check("ITEM 1/2 — the desk link action and the token scope exist (absent at base)", false)
  else {
    try {
    const intakeRow = () => T("seller_intakes").find((r) => r.brokerage_id === B1 && r.contact_id === C1)
    const hashBefore = intakeRow()?.seller_token_hash
    const ledger = () => T("agent_action_ledger")
    const lBefore = ledger().length
    const noPage = await drive(() => cp.issueSellerIntakeLink({ appointmentId: E1 }))
    check("ITEM 1 NEGATIVE — no home-value page for the seller: NO link is made, the old link is untouched, nothing is ledgered, and the agent is told why in plain words",
      noPage.r?.success === false && /no home-value page/.test(String(noPage.r?.error)) && intakeRow()?.seller_token_hash === hashBefore && ledger().length === lBefore, noPage.r ?? noPage.threw)
    const outside = await drive(() => cp.issueSellerIntakeLink({ appointmentId: u("d", 99) }))
    check("ITEM 1 NEGATIVE — an appointment outside the session's brokerage is refused before anything is read or rotated", outside.r?.success === false && /not in your brokerage/.test(String(outside.r?.error)) && intakeRow()?.seller_token_hash === hashBefore, outside.r)
    const VR = u("6", 1)
    T("valuation_requests").push({ id: VR, brokerage_id: B1, contact_id: C1, created_at: iso(-48) })
    T("home_value_estimates").push({ id: u("6", 2), valuation_request_id: VR })
    const issued = await drive(() => cp.issueSellerIntakeLink({ appointmentId: E1 }))
    const link = String(issued.r?.link ?? "")
    const token = decodeURIComponent((/[?&]intake=([^#&]+)/.exec(link) ?? [])[1] ?? "")
    const rotateRow = ledger().slice(lBefore).find((x) => x.action === "listing.seller_intake.rotate_link")
    check("ITEM 1 POSITIVE — a fresh link opens on the seller's own home-value page; only the NEW token's hash is stored; the rotation is ledgered to the agent",
      issued.r?.success === true && link.includes(`/home-value/result/${VR}?intake=`) && token.length >= 20 && intakeRow()?.seller_token_hash === createHash("sha256").update(token).digest("hex") && intakeRow()?.seller_token_hash !== hashBefore
        && rotateRow?.actor_type === "user" && rotateRow?.actor_user_id === U_AGENT && rotateRow?.brokerage_id === B1 && rotateRow?.subject_id === intakeRow()?.id, { r: issued.r ?? issued.threw, rotateRow })
    const edit = await drive(() => cp.editSellerIntakeAnswers({ appointmentId: E1, answers: { biggest_worry: "the move date" } }))
    const read = await drive(() => cp.getSellerIntakeForAppointment({ appointmentId: E1 }))
    check("ITEM 1 — an answer the agent records is stored and shown as the AGENT's (never the seller's own words)",
      edit.r?.success === true && intakeRow()?.answers?.biggest_worry?.said_by === "agent" && /agent/.test(String(read.r?.intake?.sources?.biggest_worry ?? "")) && !/^the seller/i.test(String(read.r?.intake?.sources?.biggest_worry ?? "")), { edit: edit.r ?? edit.threw, src: read.r?.intake?.sources })

    // ITEM 2 — the seller's own token writes leave evidence (LAW 5), through the existing ledger seam.
    const hv = await tryLoad("app/actions/home-value.ts")
    if (!hv || !fn(hv, "submitSellerIntakeAnswers")) check("ITEM 2 — the seller's token door loads", false)
    else {
      const l0 = ledger().length
      const sub = await drive(() => hv.submitSellerIntakeAnswers(token, { home_strengths: "The light in the kitchen", brokerage_id: B2 }))
      const subRow = ledger().slice(l0).find((x) => x.action === "listing.seller_intake.seller_answer")
      check("ITEM 2 POSITIVE (red at base) — the seller's answer leaves ONE receipt: who (the token holder: system actor, anonymous public door, no invented user), what (the keys offered and recorded), when, on the tenant the TOKEN proved",
        sub.r?.success === true && !!subRow && subRow.actor_type === "system" && !subRow.actor_user_id && subRow.brokerage_id === B1 && subRow.subject_id === intakeRow()?.id && subRow.status === "executed"
          && /home_strengths/.test(String(subRow.outcome)) && Array.isArray(subRow.detail?.keys_offered) && subRow.detail.keys_offered.includes("home_strengths") && subRow.system_source === "seller_intake_link" && !!(subRow.created_at ?? subRow.settled_at ?? subRow.updated_at), { outcome: subRow?.outcome, keys: subRow?.detail?.keys_offered, src: subRow?.system_source, when: [subRow?.created_at, subRow?.settled_at, subRow?.updated_at] })
      check("ITEM 2 — the receipt names KEYS, never the seller's words (those stay on the intake row with their own provenance)", !!subRow && !JSON.stringify(subRow).includes("light in the kitchen"))
      const l1 = ledger().length
      const def = await drive(() => hv.deferSellerIntakeAnswers(token))
      check("ITEM 2 POSITIVE (red at base) — \"I'll send this later\" leaves its receipt too (system actor, the token's tenant)",
        def.r?.success === true && ledger().slice(l1).some((x) => x.action === "listing.seller_intake.seller_defer" && x.actor_type === "system" && x.brokerage_id === B1 && x.status === "executed"), { def: def.r ?? def.threw, rows: ledger().slice(l1).map((x) => x.action) })
      const l2 = ledger().length
      const bad = await drive(() => hv.submitSellerIntakeAnswers("Z".repeat(32), { home_strengths: "x" }))
      const stale = await drive(() => hv.deferSellerIntakeAnswers(String(G.__W158E.firstToken ?? "Y".repeat(32))))
      check("ITEM 2 NEGATIVE — a wrong token, and the seller's FIRST token after the agent rotated it, are refused neutrally and write NO receipt on anyone's tenant",
        bad.r?.success === false && stale.r?.success === false && /no longer active/.test(String(bad.r?.error)) && ledger().length === l2, { bad: bad.r, stale: stale.r })
    }
    } catch (e) { check("§L ran to the end without throwing", false, (e as Error).message) }
  }

  // ═══ §L2 — THE ADMIN'S REACH OVER ANOTHER AGENT'S APPOINTMENT (PR #52 review, 2026-12-03) ═══════════════════════════════════
  // The desk's doors admitted "the appointment's agent, or anyone on the tenant admin roster" — a team lead read and changed
  // another TEAM's seller answers by appointment id, and an office broker another OFFICE's. Driven here: the one composed rule
  // (lib/auth/agent-work-oversight.ts) on a two-office, two-team tenant, then the three desk doors and the two older doors of the
  // same file through the real actions with the session seat switched.
  section("§L2 · REACH — a team lead's and an office broker's reach over another agent's appointment is their team / their office, never the tenant by user type")
  const OV = await tryLoad("lib/auth/agent-work-oversight.ts")
  const cp2 = await tryLoad("app/actions/listing-appointment-copilot.ts")
  if (!OV || !fn(OV, "assertOverseesAgentWork") || !cp2) check("§L2 — the reach rule and the desk actions load", false)
  else {
    const mem = G.__W158E.mem as MemClient
    const keep: Record<string, number> = Object.fromEntries(["users", "agents"].map((t) => [t, T(t).length]))
    const before = { agent: { ...T("agents").find((a) => a.id === A1) }, user: { ...T("users").find((x) => x.id === U_AGENT) }, tables: { locations: mem.tables.locations, teams: mem.tables.teams, organization_members: mem.tables.organization_members, team_members: mem.tables.team_members } }
    try {
    const OF_N = u("f", 1), OF_S = u("f", 2), TM_N = u("7", 1), TM_S = u("7", 2), A2 = u("e", 2)
    const BR_N = u("a", 11), BR_S = u("a", 12), LEAD_N = u("a", 13), LEAD_S = u("a", 14), OWNER = u("a", 15), CO = u("a", 16), AG2 = u("a", 17), BR_X = u("a", 18)
    mem.tables.locations = [{ id: OF_N, brokerage_id: B1, status: "active", managing_broker_user_id: null }, { id: OF_S, brokerage_id: B1, status: "active", managing_broker_user_id: null }]
    mem.tables.teams = [{ id: TM_N, brokerage_id: B1, location_id: OF_N, team_lead_id: LEAD_N, deleted_at: null }, { id: TM_S, brokerage_id: B1, location_id: OF_S, team_lead_id: LEAD_S, deleted_at: null }]
    mem.tables.organization_members = [{ id: u("9", 31), brokerage_id: B1, user_id: OWNER, scope_kind: "tenant", location_id: null, team_id: null, access_level: "leadership", revoked_at: null }]
    mem.tables.team_members = []
    Object.assign(T("agents").find((a) => a.id === A1) as Row, { team_id: TM_N, location_id: OF_N })
    Object.assign(T("users").find((x) => x.id === U_AGENT) as Row, { location_id: OF_N, team_id: TM_N })
    T("agents").push({ id: A2, user_id: AG2, brokerage_id: B1, team_id: TM_S, location_id: OF_S })
    const seat = (id: string, user_type: string, location_id: string | null = null, brokerage_id = B1) => ({ id, brokerage_id, user_type, location_id, team_id: null, first_name: "Seat", last_name: user_type, email: `${user_type}-${id.slice(0, 8)}@harbour.test` })
    T("users").push(seat(BR_N, "broker", OF_N), seat(BR_S, "broker", OF_S), seat(LEAD_N, "team_lead"), seat(LEAD_S, "team_lead"), seat(OWNER, "broker_owner"), seat(CO, "compliance_officer"), seat(AG2, "agent", OF_S), seat(BR_X, "broker", null, B2))
    const reach = (userId: string, userType: string, owner: string | null = U_AGENT, brokerageId = B1, db: unknown = svc()) => OV.assertOverseesAgentWork(db, { userId, brokerageId, userType }, owner, "appointment") as Promise<{ ok: boolean; error?: string; basis?: string }>
    const r = { own: await reach(U_AGENT, "agent"), brN: await reach(BR_N, "broker"), brS: await reach(BR_S, "broker"), leadN: await reach(LEAD_N, "team_lead"), leadS: await reach(LEAD_S, "team_lead"), owner: await reach(OWNER, "broker_owner"), co: await reach(CO, "compliance_officer"), ag2: await reach(AG2, "agent") }
    check("REACH POSITIVE — the appointment's own agent, the broker of ITS office, the lead of ITS team, the tenant owner (a recorded tenant-wide grant) and the compliance officer may open it",
      r.own.ok && r.brN.ok && r.leadN.ok && r.owner.ok && r.co.ok, r)
    check("REACH NEGATIVE (the finding) — the broker of ANOTHER office and the lead of ANOTHER team are refused, each in words that say why",
      !r.brS.ok && /office outside your assignment/.test(String(r.brS.error)) && !r.leadS.ok && /another team/.test(String(r.leadS.error)), { brS: r.brS, leadS: r.leadS })
    check("REACH NEGATIVE — another agent of the same brokerage is not an admin at all", !r.ag2.ok && /Only the appointment's agent or a brokerage admin/.test(String(r.ag2.error)), r.ag2)
    const refusing = (table: string) => new Proxy(svc() as any, { get(t, p) { return p === "from" ? (tb: string) => tb === table ? new Proxy({}, { get(_x, k) { return k === "then" ? (res: (v: unknown) => unknown) => res({ data: null, error: { message: "permission denied" } }) : () => refusing(table).from(table) } }) : t.from(tb) : t[p] } })
    const blindOffice = await reach(BR_N, "broker", U_AGENT, B1, refusing("locations")), blindTeam = await reach(LEAD_N, "team_lead", U_AGENT, B1, refusing("teams")), blindOwner = await reach(BR_N, "broker", U_AGENT, B1, refusing("agents"))
    check("REACH NEGATIVE (fail closed) — offices, teams or the owning agent that cannot be READ refuse the door, even for the seats the rule would admit (a refused read is never 'no office' or 'tenant-wide')",
      !blindOffice.ok && /held until it can/.test(String(blindOffice.error)) && !blindTeam.ok && /held until it can/.test(String(blindTeam.error)) && !blindOwner.ok && /could not be read/.test(String(blindOwner.error)), { blindOffice, blindTeam, blindOwner })
    // One office only → nothing to narrow for a broker (no single-office tenant is locked out); a team lead is still their team.
    ;(mem.tables.locations as Row[])[1].status = "inactive"
    const oneOffice = { brS: await reach(BR_S, "broker"), leadS: await reach(LEAD_S, "team_lead") }
    ;(mem.tables.locations as Row[])[1].status = "active"
    check("REACH CONTROL — with ONE active office a broker's reach is the tenant (nothing to narrow: no single-office tenant is locked out), and the other team's lead is STILL refused",
      oneOffice.brS.ok && !oneOffice.leadS.ok, oneOffice)

    // The doors themselves, with the session seat switched (the tenant and the seat come from the session; nothing from the request).
    const as = async <R,>(userId: string, f: () => Promise<R>): Promise<{ r: any; threw: string | null }> => { G.__W158E.sessionUser = userId; try { return await drive(f as () => Promise<any>) } finally { G.__W158E.sessionUser = undefined } }
    const intake = () => T("seller_intakes").find((x) => x.brokerage_id === B1 && x.contact_id === C1)
    const snap = () => JSON.stringify({ answers: intake()?.answers ?? null, hash: intake()?.seller_token_hash ?? null, ledger: T("agent_action_ledger").length, ev: T("calendar_events").find((e) => e.id === E1)?.metadata ?? null })
    const s0 = snap()
    const refusedAll = async (userId: string) => {
      const a = await as(userId, () => cp2.getSellerIntakeForAppointment({ appointmentId: E1 }))
      const b = await as(userId, () => cp2.editSellerIntakeAnswers({ appointmentId: E1, answers: { biggest_worry: "written by a seat with no reach" } }))
      const c = await as(userId, () => cp2.issueSellerIntakeLink({ appointmentId: E1 }))
      const d = await as(userId, () => cp2.recordListingMeetingOutcome({ appointmentId: E1, outcome: { decision: "thinking_it_over" } as never }))
      const e = await as(userId, () => cp2.resumeListingPresellDrip({ presentationId: P_RES }))
      return { all: [a, b, c, d, e].every((x) => x.r?.success === false), read: a.r, errors: [a, b, c, d, e].map((x) => String(x.r?.error ?? x.threw)) }
    }
    const xBrS = await refusedAll(BR_S), xLeadS = await refusedAll(LEAD_S), xAg2 = await refusedAll(AG2), xOther = await refusedAll(BR_X)
    check("DOORS NEGATIVE (the finding) — the other office's broker and the other team's lead are refused at all five doors (read the answers, change them, rotate the seller's link, record the outcome, resume the held parts); no answer is returned",
      xBrS.all && xLeadS.all && !("intake" in (xBrS.read ?? {})) && !("intake" in (xLeadS.read ?? {})) && xBrS.errors.every((e) => /outside your assignment/.test(e)) && xLeadS.errors.every((e) => /another team/.test(e)), { xBrS: xBrS.errors, xLeadS: xLeadS.errors })
    check("DOORS NEGATIVE — another agent, and a broker of ANOTHER brokerage, are refused at all five doors", xAg2.all && xOther.all && xOther.errors.every((e) => /not in your brokerage/.test(e)), { xAg2: xAg2.errors, xOther: xOther.errors })
    check("DOORS NEGATIVE — after those twenty refusals nothing changed: the seller's answers, the link's hash, the action ledger and the appointment are byte-identical", snap() === s0, { before: s0.slice(0, 200), after: snap().slice(0, 200) })
    const okBrN = await as(BR_N, () => cp2.getSellerIntakeForAppointment({ appointmentId: E1 })), okLeadN = await as(LEAD_N, () => cp2.getSellerIntakeForAppointment({ appointmentId: E1 })), okOwner = await as(OWNER, () => cp2.getSellerIntakeForAppointment({ appointmentId: E1 }))
    const l0 = T("agent_action_ledger").length
    const editBrN = await as(BR_N, () => cp2.editSellerIntakeAnswers({ appointmentId: E1, answers: { biggest_worry: "the survey, per the office broker" } }))
    const editRow = T("agent_action_ledger").slice(l0).find((x) => x.action === "listing.seller_intake.edit")
    check("DOORS POSITIVE — the appointment's own office broker, its team's lead and the tenant owner read the answers; the office broker's correction is stored as the AGENT-side speaker's and ledgered to that broker",
      okBrN.r?.success === true && !!okBrN.r?.intake && okLeadN.r?.success === true && okOwner.r?.success === true && editBrN.r?.success === true && intake()?.answers?.biggest_worry?.said_by === "agent" && editRow?.actor_user_id === BR_N && editRow?.brokerage_id === B1, { okBrN: okBrN.r?.success, okLeadN: okLeadN.r ?? okLeadN.threw, okOwner: okOwner.r ?? okOwner.threw, editBrN: editBrN.r ?? editBrN.threw, editRow })
    // ── WHOSE APPOINTMENT IS IT? (PR #52 second review, 2026-12-03) ─────────────────────────────────────────────────────────────
    // A listing appointment booked WITHOUT a listing (the CRM's consultation scheduler; the seller's own booking) has no
    // agent_user_id column: the booking records its agent in metadata. The desk compared the column alone, so the appointment's OWN
    // agent was refused. Every appointment above carried the column, so no check could see it. Driven through the real doors.
    {
      const E_CRM = u("d", 41), E_UID = u("d", 42), E_NONE = u("d", 43), E_FOREIGN = u("d", 44), A_FOREIGN = u("e", 44)
      const evs = T("calendar_events"), evLen = evs.length, agLen = T("agents").length
      const noCol = (id: string, metadata: Row): Row => ({ id, brokerage_id: B1, status: "scheduled", event_type: "listing_appointment", entity_type: "contact", entity_id: C1, agent_user_id: null, start_at: iso(200), metadata: { lead_time_policy: { mode: "standard", full_programme_available: true }, ...metadata } })
      // An agents row of ANOTHER brokerage that (impossibly) points at this agent's user: only the tenant predicate keeps it out.
      T("agents").push({ id: A_FOREIGN, user_id: U_AGENT, brokerage_id: B2, team_id: null, location_id: null })
      evs.push(noCol(E_CRM, { agentId: A1 }), noCol(E_UID, { agent_id: U_AGENT }), noCol(E_NONE, {}), noCol(E_FOREIGN, { agentId: A_FOREIGN }))
      try {
        const read = (userId: string, appointmentId: string) => as(userId, () => cp2.getSellerIntakeForAppointment({ appointmentId }))
        const own = { byAgentsId: await read(U_AGENT, E_CRM), byUsersId: await read(U_AGENT, E_UID) }
        const l1 = T("agent_action_ledger").length
        const ownOutcome = await as(U_AGENT, () => cp2.recordListingMeetingOutcome({ appointmentId: E_CRM, outcome: { decision: "thinking_it_over" } as never }))
        check("WHOSE APPOINTMENT POSITIVE (the finding) — a booking with NO agent_user_id column opens to its own agent: named in metadata as an agents.id (the CRM scheduler) and as a users.id; the same agent passes the meeting-outcome gate",
          own.byAgentsId.r?.success === true && own.byUsersId.r?.success === true && !/Only the appointment's agent|another team|outside your assignment|not assigned to any office/.test(String(ownOutcome.r?.error ?? "")), { byAgentsId: own.byAgentsId.r ?? own.byAgentsId.threw, byUsersId: own.byUsersId.r ?? own.byUsersId.threw, outcome: ownOutcome.r ?? ownOutcome.threw, ledgered: T("agent_action_ledger").length - l1 })
        const other = { ag2: await read(AG2, E_CRM), brS: await read(BR_S, E_CRM), leadS: await read(LEAD_S, E_CRM), brN: await read(BR_N, E_CRM), leadN: await read(LEAD_N, E_CRM) }
        check("WHOSE APPOINTMENT NEGATIVE — the resolved agent is the one the REACH rule is asked about: another agent, the other office's broker and the other team's lead are refused on that booking, each in its own words; its own office's broker and its own team's lead are admitted",
          other.ag2.r?.success === false && /Only the appointment's agent/.test(String(other.ag2.r?.error)) && other.brS.r?.success === false && /outside your assignment/.test(String(other.brS.r?.error)) && other.leadS.r?.success === false && /another team/.test(String(other.leadS.r?.error)) && other.brN.r?.success === true && other.leadN.r?.success === true,
          { ag2: other.ag2.r?.error, brS: other.brS.r?.error, leadS: other.leadS.r?.error, brN: other.brN.r?.success, leadN: other.leadN.r?.success })
        const nobody = { agent: await read(U_AGENT, E_NONE), brN: await read(BR_N, E_NONE), leadN: await read(LEAD_N, E_NONE), owner: await read(OWNER, E_NONE) }
        check("WHOSE APPOINTMENT NEGATIVE (fail closed) — a booking that names NO agent anywhere is nobody's: an agent, an office broker and a team lead are refused; only the tenant-wide owner opens it",
          nobody.agent.r?.success === false && nobody.brN.r?.success === false && nobody.leadN.r?.success === false && nobody.owner.r?.success === true, { agent: nobody.agent.r?.error, brN: nobody.brN.r?.error, leadN: nobody.leadN.r?.error, owner: nobody.owner.r?.success })
        const foreign = await read(U_AGENT, E_FOREIGN)
        check("WHOSE APPOINTMENT NEGATIVE (tenant proof) — an agent id recorded on the booking that belongs to ANOTHER brokerage resolves to nobody, even when that foreign row points at this very user",
          foreign.r?.success === false && /Only the appointment's agent/.test(String(foreign.r?.error)), foreign.r ?? foreign.threw)
        const realService = G.__W158E.service
        const blindAgents = (): any => new Proxy(realService() as any, { get(t, p) { return p === "from" ? (tb: string) => tb === "agents" ? new Proxy({}, { get(_x, k) { return k === "then" ? (res: (v: unknown) => unknown) => res({ data: null, error: { message: "permission denied" } }) : () => blindAgents().from("agents") } }) : t.from(tb) : t[p] } })
        G.__W158E.service = blindAgents
        let refusedAgents: { r: any; threw: string | null }
        try { refusedAgents = await read(U_AGENT, E_CRM) } finally { G.__W158E.service = realService }
        check("WHOSE APPOINTMENT NEGATIVE (fail closed) — when the agents table cannot be READ, the recorded agents.id resolves to nobody and the door stays shut (a refused read is never 'this is the agent')",
          refusedAgents.r?.success === false, refusedAgents.r ?? refusedAgents.threw)
      } finally { evs.length = evLen; T("agents").length = agLen }
      const chainSrc = stripComments(src("lib/workflow-orchestrator/chains/listing-appt-prep.ts")), ovSrc = stripComments(src("lib/auth/agent-work-oversight.ts")), deskSrc = stripComments(src("app/actions/listing-appointment-copilot.ts"))
      const deskAsks = (deskSrc.match(/await appointmentAgentUserId\(svc, me\.brokerage_id/g) ?? []).length
      const columnAlone = (deskSrc.match(/\.agent_user_id !== user\.id/g) ?? []).length
      check(`ONE RESOLVER — the chain no longer defines its own (it imports the one in lib/auth/agent-work-oversight.ts); both appointment doors of the desk ask it (${deskAsks}); the only door still comparing a column alone is the PRESENTATION's (${columnAlone}), whose column the chain always fills; the desk helper is not exported (stripped source)`,
        !/function\s+resolveBookingAgentUserId\s*\(/.test(chainSrc) && /import\s*\{\s*resolveBookingAgentUserId\s*\}\s*from\s*"@\/lib\/auth\/agent-work-oversight"/.test(chainSrc) && /export\s+async\s+function\s+resolveBookingAgentUserId\s*\(/.test(ovSrc)
        && deskAsks === 2 && columnAlone === 1 && /\nasync function appointmentAgentUserId\(/.test(deskSrc) && !/export\s+async\s+function\s+appointmentAgentUserId/.test(deskSrc), { deskAsks, columnAlone })
      check("…POSITIVE CONTROL: the same patterns see a door that compares the column alone, and a second private resolver in the chain; a mention in a comment is not counted",
        ("if ((ev as X).agent_user_id !== user.id && !R.has(t)) return no".match(/\.agent_user_id !== user\.id/g) ?? []).length === 1 && /function\s+resolveBookingAgentUserId\s*\(/.test("async function resolveBookingAgentUserId(svc) {}") && !/function\s+resolveBookingAgentUserId\s*\(/.test(stripComments("// async function resolveBookingAgentUserId(svc) {}")))
    }
    const copilotSrc = stripComments(src("app/actions/listing-appointment-copilot.ts"))
    const rosterGates = (copilotSrc.match(/!TENANT_ADMIN_USER_TYPES\.has\(/g) ?? []).length, reachCalls = (copilotSrc.match(/await outOfReach\(svc, user\.id, me,/g) ?? []).length
    check(`REACH WIRING — every door of the desk file that admits the roster (${rosterGates}) also asks the reach rule (${reachCalls}); the helper is not exported (an export of a "use server" file is a public endpoint) (stripped source)`,
      rosterGates >= 3 && reachCalls === rosterGates && /\nasync function outOfReach\(/.test(copilotSrc) && !/export\s+async\s+function\s+outOfReach/.test(copilotSrc), { rosterGates, reachCalls })
    check("…POSITIVE CONTROL: the same count sees a roster gate with no reach call beside it, and ignores one in a comment",
      (stripComments("if (x !== user.id && !TENANT_ADMIN_USER_TYPES.has(t)) return no").match(/!TENANT_ADMIN_USER_TYPES\.has\(/g) ?? []).length === 1 && (stripComments("// await outOfReach(svc, user.id, me, x)").match(/await outOfReach\(svc, user\.id, me,/g) ?? []).length === 0)
    } catch (e) { check("§L2 ran to the end without throwing", false, (e as Error).stack ?? (e as Error).message) }
    finally {
      // Put the world back exactly: later sections were written against one agent seat and no offices.
      G.__W158E.sessionUser = undefined
      for (const t of Object.keys(keep)) T(t).length = keep[t]
      const a = T("agents").find((x) => x.id === A1) as Row, usr = T("users").find((x) => x.id === U_AGENT) as Row
      for (const k of Object.keys(a)) if (!(k in before.agent)) delete a[k]
      for (const k of Object.keys(usr)) if (!(k in before.user)) delete usr[k]
      for (const [t, v] of Object.entries(before.tables)) { if (v === undefined) delete (mem.tables as Record<string, unknown>)[t]; else (mem.tables as Record<string, unknown>)[t] = v }
    }
  }

  // ═══ §M — THE MEETING REEL'S CALLER: drip enrollment queues ONE priced reel per presentation, for the meeting only ══════════
  section("§M · MEETING REEL — enrollment queues exactly ONE priced reel keyed to the presentation, attached to no section, never sent; a re-run reuses it; no CMA → the skip in words")
  if (!drip) check("§M — section-drip loads", false)
  else {
    try {
    const reelRows = (p: string) => T("remotion_composition_renders").filter((x) => x.entity_type === "listing_presentation" && x.entity_id === p && x.composition_id === "CMAReel")
    const callsFor = (p: string) => (G.__W158E.reelCalls as Row[]).filter((c) => c.entityId === p)
    const m1 = await drive(() => drip.materializePresentationSections(P_REEL, svc()))
    const rid = m1.r?.meetingReel?.renderId
    const secs = T("presentation_sections").filter((x) => x.presentation_id === P_REEL)
    check("MEETING REEL POSITIVE (red at base) — enrollment of a listing presentation with a CMA and comparables queues exactly ONE priced reel keyed to the presentation (entity listing_presentation), says so on the receipt, and enrollment succeeds",
      m1.r?.ok === true && m1.r?.inserted > 0 && m1.r?.meetingReel?.ok === true && m1.r?.meetingReel?.reused === false && callsFor(P_REEL).length === 1 && callsFor(P_REEL)[0].entityType === "listing_presentation"
        && reelRows(P_REEL).length === 1 && reelRows(P_REEL)[0].id === rid && reelRows(P_REEL)[0].brokerage_id === B1,
      { r: m1.r?.meetingReel ?? m1.threw, inserted: m1.r?.inserted, calls: callsFor(P_REEL).length, rows: reelRows(P_REEL).length })
    const comps: Row[] = callsFor(P_REEL)[0]?.comparables ?? []
    check("MEETING REEL POSITIVE — it is the PRICED reel (the figure finder sees a comparable sale price in what is queued) from THIS tenant's CMA only",
      comps.length === 3 && mentionsFigure(JSON.stringify(comps), /612,?345/) && comps.every((c) => /Alpha/.test(String(c.address))), comps)
    check("MEETING REEL NEGATIVE — the reel is attached to NO section row of the presentation (no render_id, no body field names it)",
      secs.length > 0 && !!rid && secs.every((s) => s.render_id !== rid && !JSON.stringify(s.body ?? {}).includes(String(rid))), secs.map((s) => [s.section_key, s.render_id]))
    const m2 = await drive(() => drip.materializePresentationSections(P_REEL, svc()))
    check("MEETING REEL NEGATIVE — a second enrollment / re-run does NOT queue a second reel: the receipt says it reused the one already queued",
      m2.r?.ok === true && m2.r?.meetingReel?.ok === true && m2.r?.meetingReel?.reused === true && m2.r?.meetingReel?.renderId === rid && callsFor(P_REEL).length === 1 && reelRows(P_REEL).length === 1,
      { r: m2.r?.meetingReel ?? m2.threw, calls: callsFor(P_REEL).length, rows: reelRows(P_REEL).length })
    // [control] the de-duplication is a rule, not "never queue": once the reel FAILED, the next enrollment queues a fresh one.
    reelRows(P_REEL)[0].render_status = "failed"
    const m3 = await drive(() => drip.materializePresentationSections(P_REEL, svc()))
    check("[control] a FAILED reel does not block a new one — the next enrollment queues exactly one more (the reuse rule can say no)",
      m3.r?.meetingReel?.ok === true && m3.r?.meetingReel?.reused === false && callsFor(P_REEL).length === 2 && reelRows(P_REEL).length === 2, { r: m3.r?.meetingReel ?? m3.threw })
    const n1 = await drive(() => drip.materializePresentationSections(P_NOCMA, svc()))
    check("MEETING REEL NEGATIVE — a presentation with NO CMA at this tenant: no reel is queued, the receipt says why in words, and enrollment still succeeds",
      n1.r?.ok === true && n1.r?.inserted > 0 && n1.r?.meetingReel?.ok === false && /no CMA report/.test(String(n1.r?.meetingReel?.skipped)) && callsFor(P_NOCMA).length === 0 && reelRows(P_NOCMA).length === 0,
      { r: n1.r?.meetingReel ?? n1.threw, inserted: n1.r?.inserted })
    // A refused existence check FAILS CLOSED: "could not check" never becomes a second paid reel.
    const render2 = await tryLoad("lib/listing-presentation/section-render.ts")
    const refusing = new Proxy(svc(), { get(t: any, p) {
      if (p !== "from") return t[p]
      return (tbl: string) => {
        if (tbl !== "remotion_composition_renders") return t.from(tbl)
        const b: any = new Proxy({}, { get(_o, k) { return k === "then" ? (res: any) => res({ data: null, error: { message: "permission denied for table remotion_composition_renders", code: "42501" } }) : () => b } })
        return b
      }
    } })
    const f1 = await drive(() => render2.renderMeetingCmaReelForPresentation(P_REFUSE, refusing))
    check("MEETING REEL NEGATIVE — when the check for an existing reel is REFUSED, nothing is queued and the skip names the refusal (fail closed)",
      f1.r?.ok === false && /could not check for an existing meeting reel/.test(String(f1.r?.skipped)) && callsFor(P_REFUSE).length === 0, f1.r ?? f1.threw)
    const f2 = await drive(() => render2.renderMeetingCmaReelForPresentation(P_REFUSE, svc()))
    check("[control] the same presentation with a readable table DOES queue its reel (the refusal, not the fixture, stopped it)", f2.r?.ok === true && callsFor(P_REFUSE).length === 1, f2.r ?? f2.threw)
    // Stripped source: no seller-facing send path in section-drip.ts names the meeting reel.
    const dripSrc = src("lib/listing-presentation/section-drip.ts")
    const bodyOf = (name: string): string => {
      const i = dripSrc.search(new RegExp(`(?:export )?(?:async )?function ${name}\\b`))
      if (i < 0) return ""
      const rest = dripSrc.slice(i + 1)
      const j = rest.search(/\n(?:export )?(?:async )?function |\nexport (?:interface|type|const) /)
      return dripSrc.slice(i, j < 0 ? undefined : i + 1 + j)
    }
    const REEL_TOKEN = /renderMeetingCmaReelForPresentation|meetingReel|\bCMAReel\b/
    const SEND_PATHS = ["deliverDueSections", "sendSectionEmail", "composeSectionEmail", "chooseTouchVideo", "attachChapterReelsToSections", "loadPresentationContext"]
    const bodies = SEND_PATHS.map((n) => [n, bodyOf(n)] as const)
    check("MEETING REEL NEGATIVE — no seller-facing send path in section-drip.ts (deliver / send / compose / choose-video / attach) names the meeting reel (stripped source)",
      bodies.every(([, b]) => b.length > 0) && bodies.every(([, b]) => !REEL_TOKEN.test(b)), bodies.map(([n, b]) => [n, b.length, REEL_TOKEN.test(b)]))
    check("[control] the same finder SEES the meeting reel in the enrollment path (materializePresentationSections) — it is not blind",
      REEL_TOKEN.test(bodyOf("materializePresentationSections")) && /renderMeetingCmaReelForPresentation\(presentationId, supabase\)/.test(bodyOf("materializePresentationSections")))
    } catch (e) { check("§M ran to the end without throwing", false, (e as Error).message) }
  }

  console.log(`\n${passed} passed, ${failed} failed`)
  console.log(failed === 0 ? "WAVE158_E_PASS" : "WAVE158_E_FAIL")
  if (fails.length) console.log(`FAILED:\n  - ${fails.join("\n  - ")}`)
  console.log(`
BLIND SPOTS
  · The database is in memory; RLS on seller_intakes and the partial unique index are not exercised here (the integrator applied the migration and read both back from the live database; no signed-in seat drove them).
  · §I drives the voice door with the session, the stage machine and the TRIGGER stubbed (the trigger is captured, not run):
    it proves the door hands the one trigger a real booking row with origin voice_command; the trigger's own work from that
    row (event, run, intake) is proven by driving the trigger's intake step directly and by test:wave157-m1. No portal door that
    books a listing appointment was found (the 'portal' door value exists for the intake's own answers only).
  · Door reachability is proven by stripped-source scan + the trigger driven directly; the chain end-to-end from each door is
    test:wave157-m1's job.
  · §J drives seller-cma with the session client and requireAuth stubbed (RLS is not exercised). The appraiser packet is judged
    by stripped source (its upgrade path and table), not rendered: composeAppraiserPacket needs the PDF engine, storage and the
    comp providers. lib/listing-presentation/meeting-kit.ts:220 still reads property_upgrades directly (lane 158H's file).
  · §H drives section-render with the model, the brand cascade and the marketing-system resolver stubbed; the deterministic
    narration is what is rendered. The priced meeting reel is proven by its enqueue input, not by a rendered frame.
  · D-ID revision binding compares approved_at with completed_at; a row with either missing is treated as current (the legacy
    approval door's rows). A Remotion review recorded without output_url is likewise treated as current.
  · The sponsor-seat stop is the existing entitlement gate (mayUseAndAfford) — it HOLDS the touch; it does not withdraw the series.
  · The fair-housing screen is a PHRASE matcher (lib/compliance-rules/fair-housing-patterns.ts), not an intent classifier: §K proves
    each Fair Housing Act class with positive and negative examples, but a paraphrase none of its patterns names still passes. Age
    alone is not an FHA class; 55+ wording is judged by lib/compliance/fair-housing-older-persons.ts, not here.
  · §G2 "unreachable" is judged by the ADDRESS's shape (touchVideoUnreachableReason: scheme, loopback / private / link-local /
    single-label hosts), not by a network probe: a public-looking https address that answers 404 is not seen. "verified_playable"
    on the receipt means the resolver's verdict (a finished render with an output) plus that address rule — never a fetch.
  · §D's "status still 'scheduled' with a sent receipt" row is planted: no writer in the tree was found that leaves a row so; the
    rule is defence in depth on both the re-planner and the send side.
  · §L drives the copilot desk with the session stubbed to the booking's agent (RLS not exercised) and home-value.ts with its
    booking / capture / e-mail imports stubbed (only the intake path runs). The in-memory ledger does not stamp created_at (the
    live column defaults it); the receipt's "when" is read from the settle stamp here. The card itself is judged by stripped
    source, not rendered.
  · §M drives the REAL meeting-reel producer from the REAL enrollment, with the enqueue a counted stub that writes the row the
    real enqueue writes (status queued); no render runs. The one-per-presentation rule is a read-then-insert with no unique
    index behind it, so two enrollments racing in the same instant could each queue one (not driven here). The send-path
    absence is a stripped-source scan of section-drip.ts's named send functions, not a run of every sender in the tree.
`)
  process.exit(failed === 0 ? 0 : 1)
}

main().catch((e) => { console.error(e); console.log(`\n${passed} passed, ${failed + 1} failed\nWAVE158_E_FAIL`); process.exit(1) })
