#!/usr/bin/env tsx
/**
 * scripts/wave159-yrc-guard.ts — wave 159, round Y REVIEW REPAIR, lane RC (deals / money / listing presentation).
 *
 *   C2  a chapter clip is never reused or delivered across presentations or across regrouped chapters
 *   C3  update / delete / unassign a coordinator only inside the actor's reach; unassign ENDS the row and clears the column
 *   C4  ended assignments do not count against max_active_deals; the writer's three steps leave a consistent state on refusal
 *   C5  caller metadata cannot override the judged fields of a seller-decision audit row; approved_by_role is the session's
 *   C7  a portal-only chapter lands its carried sections
 *   C9  two non-agent payables on one side are duplicates only when they record the same figures
 *   C10 the commission reaper reads every closed-equivalent deal in pages, and an exception's deadline anchors on its first detection
 *   C11 a refused closed-deal correction (zero rows, version unchanged) is not reported as a concurrent change
 *   C14 / C15 report only (see the lane report)
 *
 * Every scenario DRIVES the product on scripts/in-memory-supabase.ts; provider modules are stubs, nothing leaves the process.
 * Source scans read STRIPPED source (scripts/strip-comments.ts), each beside a positive control for its finder.
 * RED AT BASE: W159YRC_ROOT=<pre-fix tree> loads that tree's modules.
 */
import { registerHooks } from "node:module"
import { readFileSync, existsSync, statSync } from "node:fs"
import { pathToFileURL } from "node:url"
import { join } from "node:path"
import { randomUUID } from "node:crypto"
import { memSupabase, type MemClient, type Row } from "./in-memory-supabase"
import { stripComments, blankStrings } from "./strip-comments"
import { makeSimulatedPlaybackFetch } from "./simulated-playback-fetch"

const SIMULATED_PLAYBACK = makeSimulatedPlaybackFetch()
const ROOT = process.env.W159YRC_ROOT || process.cwd()
const ORIGIN = "https://app.test"
process.env.NEXT_PUBLIC_APP_URL = ORIGIN
let passed = 0, failed = 0
const fails: string[] = []
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; console.log(`  ✓ ${name}`) } else { failed++; fails.push(name); console.log(`  ✗ ${name}${detail !== undefined ? `\n      ${JSON.stringify(detail)?.slice(0, 700)}` : ""}`) }
}
const section = (s: string) => console.log(`\n═══ ${s} ═══`)
const raw = (f: string) => { const p = join(ROOT, f); return existsSync(p) ? readFileSync(p, "utf8") : "" }
const src = (f: string) => stripComments(raw(f))
const code = (f: string) => blankStrings(stripComments(raw(f)))

// ── seams (installed BEFORE any product module loads) ────────────────────────────────────────────────────────────────────
const G = globalThis as any
G.__YRC = {
  mem: null as MemClient | null, sends: [] as Row[], videoCalls: [] as Row[], seat: null as any, authUser: null as any, handed: [] as Row[],
  approvedDeck: null as null | ((i: Row) => Row | Promise<Row>), agentRecord: null as string | null, meterAllowed: false,
  sectionRenders: [] as string[], narrations: [] as string[], reelCalls: [] as Row[], buyerRenders: [] as string[],
}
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
G.__YRC.service = () => joined(G.__YRC.mem)
const real = (rel: string) => JSON.stringify(pathToFileURL(join(ROOT, rel)).href)
const SESSION_CTX = `export async function getAgentContext(){ return globalThis.__YRC.seat ?? { userId: "", agentId: null, brokerageId: null, teamId: null, userType: "", role: "", isAuthenticated: false } }`
function aliasPath(rel: string): string | null {
  for (const c of [rel, `${rel}.ts`, `${rel}.tsx`, `${rel}/index.ts`, `${rel}/index.tsx`]) { const p = join(ROOT, c); if (existsSync(p) && !statSync(p).isDirectory()) return p }
  return null
}
const ACTING = aliasPath("lib/platform/acting-context")
const BY_SPEC: Record<string, string> = {
  "server-only": "export {}",
  "@/lib/supabase/service": "export function createServiceClient(){ return globalThis.__YRC.service() }",
  "@/lib/supabase/server": "export async function createClient(){ const M = globalThis.__YRC; const s = M.service(); return new Proxy(s, { get(t, p){ if (p === 'auth') return { getUser: async () => M.authUser ? { data: { user: M.authUser }, error: null } : { data: { user: null }, error: { message: 'no session' } } }; return t[p] } }) }; export { createClient as createServerClient }",
  "@/lib/identity/get-agent-context": SESSION_CTX,
  "@/lib/identity": `${SESSION_CTX}${ACTING ? `; export { resolveWriteContext, resolveActingContext, READ_ONLY_ACTING_ERROR } from ${JSON.stringify(pathToFileURL(ACTING).href)}` : ""}`,
  "next/headers": "export async function headers(){ return new Map([['user-agent', 'wave159-yrc-guard']]) }; export async function cookies(){ return { get(){}, getAll(){ return [] }, set(){}, delete(){} } }",
  "next/cache": "export function revalidatePath(){}; export function revalidateTag(){}; export function unstable_noStore(){}; export function unstable_cache(f){ return f }",
  "@/lib/ai/models": `export async function generateTextRouted(){ return { text: "fixture summary" } }`,
  "@/lib/ai": "export async function generateAIResponse(){ return { text: '{}' } }",
  "@/lib/providers/dispatch": "export async function dispatchEmail(p){ const M = globalThis.__YRC; M.sends.push(p); return { success: true, messageId: 'sg' + M.sends.length + '.f', providerKey: 'sendgrid' } }; export async function dispatchVideo(p){ const M = globalThis.__YRC; M.videoCalls.push(p); return { success: true, messageId: 'did-job-' + M.videoCalls.length } }",
  "@/lib/storage/signed-doc-url": `export * from ${real("lib/storage/signed-doc-url.ts")}; export async function grantDoorLinksInText(_s, t){ return { ok: true, text: t } }`,
  "@/lib/security/secret-crypto": "export const encryptSecret = (x) => x; export const decryptSecret = (x) => x; export const isEncrypted = () => false",
  "@/lib/documents/presentation-deck": `export * from ${real("lib/documents/presentation-deck.ts")}; import * as R from ${real("lib/documents/presentation-deck.ts")}; export async function getApprovedDeck(i, d){ const M = globalThis.__YRC; return M.approvedDeck ? M.approvedDeck(i) : R.getApprovedDeck(i, d) }`,
  "@/lib/platform/site-url": `export function siteUrl(){ return ${JSON.stringify(ORIGIN)} }`,
  "@/lib/kernel/event-fanout": "export async function writePortalUpdate(){}",
  "@/lib/kernel/events": "export const KernelEvent = { PRESENTATION_SECTION_DELIVERED: 'presentation_section_delivered', VIDEO_GENERATION_REQUESTED: 'video_generation_requested' }",
  "@/lib/kernel/emit": "export const emitKernelEvent = async () => ({ inserted: true }); export const asWriteResult = () => ({ error: null })",
  "@/lib/video/avatar-render-orchestrator": "export async function resolveAvatarCompositeState(){ return { state: 'not_declared' } }",
  "@/lib/events/lifecycle-event-core": "export async function recordLifecycleEvent(){ return { ok: true, deduped: false, event: { id: 'evt' }, dispatched: true } }",
  "@/lib/events/dispatcher-registry": "export function getRegisteredEventDispatcher(){ return async () => {} }",
  "@/lib/orchestrator/internal": "export async function orchestrateEvent(){}",
  "@/lib/workflow-orchestrator/engine": "export async function cancelRun(){ return { success: true } }",
  "@/lib/kernel/agent-identity-resolver": "export async function resolveUserIdToAgentRecord(){ return globalThis.__YRC.agentRecord }; export async function resolveAgentRecordToUserId(){ return null }",
  "@/lib/kernel/notification-engine": "export async function processKernelEvent(){ return {} }",
  "@/lib/kernel/write-sentinel": "export async function sentinelWrite(_s, q){ const r = await q; return !r.error }; export async function recordBestEffortLoss(){}",
  "@/lib/billing/billing-access": "export async function mayUseAndAfford(){ return { allowed: true, reason: 'ok', plan: null, remainingBudget: null } }; export const BILLING_NOTICE_SOURCES = new Set()",
  "@/lib/documents/artifact-producer": `export * from ${real("lib/documents/artifact-producer.ts")}; import * as R from ${real("lib/documents/artifact-producer.ts")}; export async function recordArtifactDeliveriesInSentBody(s, i){ return R.recordArtifactDeliveriesInSentBody(s, i) }`,
  "@/lib/kernel/brand-voice": `export * from ${real("lib/kernel/brand-voice.ts")}; export async function loadSenderVoiceBrief(){ return { version: 'v1', tagline: 'Calm plans.' } }`,
  "@/lib/video/cma-reel-orchestrator": "export const CMA_REEL_COMPOSITION_ID = 'CMAReel'; export async function enqueueCmaReelRender(){ return { ok: true, renderId: 'reel-x' } }",
  "@/lib/ai/generate": "export async function generateAIText(){ throw new Error('no model in the wave159-yrc guard') }",
  "@/lib/video/reel-brand": "export async function resolveReelBrand(){ return { primaryColor: '#1f3a5f', accentColor: '#c8a24a', brokerageName: 'Harbour & Co.', logoUrl: null } }",
  "@/lib/listing-presentation/marketing-system-resolver": "export async function resolveMarketingSystem(){ return { text: '', claims: [] } }",
  "@/lib/video/reel-voiceover": "export async function prepareReelVoiceover(){ return null }",
  "@/lib/video/video-metering": "export async function gateVideoCreation(){ return globalThis.__YRC.meterAllowed ? { allowed: true, reason: 'ok' } : { allowed: false, reason: 'stub' } }; export async function meterVideoCreation(){}",
  "@/lib/buyer-consultation/consultation-render": "export const BUYER_SECTION_SEQUENCE = []; export async function renderBuyerConsultationSlides(){ return {} }",
}
const RELATIVE_STUBS: Record<string, string> = {
  "./section-render": `export * from ${real("lib/listing-presentation/section-render.ts")}; export async function renderSectionsForPresentation(){ return { rendered: 0, skipped: 0, refused: 0, refusals: [] } }`,
  "./section-narration-orchestrator": "export async function narratePresentationSections(){ return { sections: 0, avatarNarrated: 0, voiceOnly: 0, onScreenOnly: 0, hasVoiceClone: false, hasAvatarSource: false, avatarSubmitted: 0, avatarSkipped: [], refusals: [] } }",
}
const dataUrl = (c: string) => `data:text/javascript,${encodeURIComponent(c)}`
registerHooks({
  resolve(spec: string, ctx: any, next: any) {
    if (BY_SPEC[spec] !== undefined && !(existsSync(join(ROOT, "lib/documents/presentation-deck.ts")) === false && spec === "@/lib/documents/presentation-deck")) return { url: dataUrl(BY_SPEC[spec]), shortCircuit: true }
    if (RELATIVE_STUBS[spec] !== undefined && /section-drip/.test(String(ctx?.parentURL ?? ""))) return { url: dataUrl(RELATIVE_STUBS[spec]), shortCircuit: true }
    const aliased = spec.startsWith("@/") ? aliasPath(spec.slice(2)) : null
    return aliased ? { url: pathToFileURL(aliased).href, shortCircuit: true } : next(spec, ctx)
  },
})
const tryLoad = async (p: string): Promise<any> => {
  if (!existsSync(join(ROOT, p))) { console.log(`  · ${p} does not exist in ${ROOT}`); return null }
  try { return await import(pathToFileURL(join(ROOT, p)).href) } catch (e) { console.log(`  · ${p} not loadable here (${(e as Error).message.slice(0, 240)})`); return null }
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
const T = (t: string): Row[] => (G.__YRC.mem as MemClient).tables[t] ?? []
const svc = () => G.__YRC.service() as MemClient

const DAY = 86_400_000
const DAY0 = Math.floor(Date.now() / DAY) * DAY
const NOW = new Date(DAY0 + 15 * 3_600_000)
const at = (h: number) => new Date(NOW.getTime() + h * 3_600_000)
const iso = (h: number) => at(h).toISOString()
const ZONE = "America/Chicago"
const uid = () => randomUUID()

// ── fixtures: ids ────────────────────────────────────────────────────────────────────────────────────────────────────────
const B1 = uid(), B2 = uid()
const U_AGENT = uid(), A1 = uid(), U_APPROVER = uid()
const PRES = ["NA", "NB", "FOR", "COV", "GOOD", "PORTAL"] as const
type PK = (typeof PRES)[number]
const P: Record<PK, string> = Object.fromEntries(PRES.map((k) => [k, uid()])) as any
const C: Record<PK, string> = Object.fromEntries(PRES.map((k) => [k, uid()])) as any
const E: Record<PK, string> = Object.fromEntries(PRES.map((k) => [k, uid()])) as any
const CLIP_A = uid(), CLIP_FOR = uid(), CLIP_COV = uid(), CLIP_GOOD = uid()
const DECK_KEYS = ["property_story", "cma_explanation", "local_market", "comparable_sales", "marketing_plan", "selling_process", "net_sheet", "agent_team", "next_steps"]
const chapterText = (marker: string) => Array.from({ length: 150 }, (_, i) => `${marker}${i}`).join(" ")
function deckAnswer(presentationId: string, version = 3): Row {
  return { ok: true, presentationId, appointmentId: null, audience: "seller_distribution", documentId: `doc-${version}`, version, sha256: `sha${version}`.padEnd(64, "0"), approvedAt: iso(-1), approvedBy: U_APPROVER, approvalBasis: "approved by the agent",
    sections: DECK_KEYS.map((key, i) => ({ key, title: `Chapter ${i + 1} ${key.replace(/_/g, " ")}`, order: i + 1, narrationSource: chapterText(`alpha${key.slice(0, 2)}`) })), agentMeeting: null }
}
const installDeck = () => { G.__YRC.approvedDeck = (i: Row) => (i.brokerageId !== B1 ? { ok: false, code: "not_found", reason: "not found" } : deckAnswer(i.presentationId)) }

function dripWorld(): MemClient {
  const pres = (k: PK, withEvent: boolean): Row => ({ id: P[k], brokerage_id: B1, contact_id: C[k], agent_id: A1, agent_user_id: U_AGENT, property_address: "742 Evergreen Ter, Pace FL", presentation_type: "listing", appointment_at: iso(245), appointment_id: withEvent ? E[k] : null, delivery_approved_at: iso(-1), cma_low_value: 500000, cma_mid_value: 525000, cma_high_value: 550000, cma_narrative: "Steady demand.", slide_deck: { slides: [{ title: "Your home", layout: "content" }] }, state: "FL", status: "ready", built_at: iso(-2), created_at: iso(-2) })
  const ev = (k: PK): Row => ({ id: E[k], brokerage_id: B1, status: "scheduled", timezone_name: ZONE, metadata: { lead_time_policy: { mode: "short_notice", full_programme_available: false, short_notice_acknowledged: true } }, entity_type: "contact", entity_id: C[k], agent_user_id: U_AGENT, start_at: iso(245) })
  const clip = (id: string, meta: Row): Row => ({ id, brokerage_id: B1, agent_id: A1, status: "completed", video_url: "https://bucket.test/chapter-one.mp4", thumbnail_url: "https://bucket.test/chapter-one.jpg", compliance_status: "passed", approval_status: "approved", approved_at: iso(-5), completed_at: iso(-6), video_provider: "did", provider_voice_id: null, provider_metadata: {}, script_content: "alpha script words", captions_enabled: true, video_metadata: meta })
  return memSupabase({
    brokerages: [{ id: B1, name: "Harbour & Co." }, { id: B2, name: "Second Realty" }],
    users: [{ id: U_AGENT, brokerage_id: B1, user_type: "agent", first_name: "Dana", last_name: "Reyes", email: "dana@harbour.test" }],
    agents: [{ id: A1, user_id: U_AGENT, brokerage_id: B1 }],
    agent_voice_profiles: [{ id: uid(), agent_id: A1, elevenlabs_voice_id: "voice-1", did_photo_url: "https://bucket.test/face.jpg", did_video_url: null }],
    contacts: PRES.map((k) => ({ id: C[k], brokerage_id: B1, email: `${k.toLowerCase()}@home.test`, email_opt_out: false, email_unsubscribed: false, opted_out_at: null, deleted_at: null, dnc_status: false, first_name: "Sam", last_name: "Seller" })),
    calendar_events: (["FOR", "COV", "GOOD", "PORTAL"] as PK[]).map(ev),
    listings: [],
    listing_presentations: [pres("NA", false), pres("NB", false), pres("FOR", true), pres("COV", true), pres("GOOD", true), pres("PORTAL", true)],
    seller_intakes: [],
    ai_video_projects: [clip(CLIP_FOR, {}), clip(CLIP_COV, {}), clip(CLIP_GOOD, {})],
    remotion_composition_renders: [], cma_reports: [], cma_comparables: [], property_upgrades: [], valuation_requests: [], home_value_estimates: [],
    presentation_sections: [], marketing_agent_actions: [], tasks: [], notifications: [], messages: [], email_tracking: [], agent_action_ledger: [], brokerage_settings: [],
  }, { uuidIds: true })
}
const rowsOf = (p: string) => T("presentation_sections").filter((s) => s.presentation_id === p).sort((a, b) => a.section_order - b.section_order)
const deliverAll = async () => ({ optionId: "deliver", channel: "email", format: null, waitHours: null, rationale: "the next part helps the seller now", evidence: ["history"], confidence: 0.9 })

async function main() {
  console.log(`wave159-yrc guard — ROOT=${ROOT}${process.env.W159YRC_ROOT ? "  (RED-AT-BASE RUN)" : ""}`)
  G.__YRC.mem = dripWorld()
  installDeck()
  const drip = await tryLoad("lib/listing-presentation/section-drip.ts")
  const gen = await tryLoad("lib/video/chapter-video-generator.ts")
  // The chapter clips below are narrated by the platform's licensed STOCK voice (NEUTRAL_STOCK_VOICE_ID). A likeness clip that
  // records no voice or face id is refused at send by the twin grant (presell-policy readTwinGrantAtSend, DG-02 — proven in
  // test:wave158-e), and that refusal would make every C2 clip, the negatives included, go out without its video for a reason
  // that is not the one C2 judges. With an id recorded the grant is satisfied and C2 judges only the presentation binding.
  const route = await tryLoad("lib/did/speech-route.ts")

  // ═══ C2 ═══════════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("C2 · a chapter clip is never reused or delivered across presentations, nor across regrouped chapters")
  const planOf = async (p: string) => (fn(drip, "planApprovedDeckChapters") ? drive(() => drip.planApprovedDeckChapters(svc(), { presentationId: p, brokerageId: B1, now: NOW })) : { r: undefined, threw: "planApprovedDeckChapters absent" })
  const planA = await planOf(P.NA), planB = await planOf(P.NB)
  const keysA: string[] = (planA.r?.chapters ?? []).map((c: Row) => c.idempotencyKey), keysB: string[] = (planB.r?.chapters ?? []).map((c: Row) => c.idempotencyKey)
  check("C2 POSITIVE — control: both sellers' plans read (no appointment on either, the same approved deck version, the same chapter indexes)", planA.r?.ok === true && planB.r?.ok === true && keysA.length >= 4 && keysA.length === keysB.length && planA.r.appointmentId === null && planB.r.appointmentId === null, { a: planA.r ?? planA.threw, b: planB.r ?? planB.threw })
  check("C2 NEGATIVE (red at base) — two sellers with no appointment, the same deck version and chapter index get DIFFERENT clip keys (no key of one is a key of the other)", keysA.length > 0 && keysA.every((k, i) => k !== keysB[i]) && !keysA.some((k) => keysB.includes(k)), { keysA: keysA.slice(0, 2), keysB: keysB.slice(0, 2) })
  check("C2 POSITIVE — the key names its presentation and is stable (the same plan read twice gives the same keys)", keysA.every((k) => k.startsWith(`${P.NA}:`)) && JSON.stringify((await planOf(P.NA)).r?.chapters?.map((c: Row) => c.idempotencyKey)) === JSON.stringify(keysA), keysA.slice(0, 1))
  const K = fn(drip, "chapterClipKey")
  const base = { presentationId: P.NA, appointmentId: null, deckVersion: "3", index: 1, of: 4, covers: ["property_story", "cma_explanation"] }
  check("C2 NEGATIVE (red at base) — a re-plan that regroups the chapter (same index, other covered sections) gets a different key, so a stale clip is not reused; the order of covers does not matter",
    !!K && K(base) !== K({ ...base, covers: ["property_story", "local_market"] }) && K(base) === K({ ...base, covers: ["cma_explanation", "property_story"] }) && K(base) !== K({ ...base, presentationId: P.NB }) && K(base) === K({ ...base }), K ? K(base) : "chapterClipKey absent")

  // the generator: never reuses another presentation's clip, even on a forged key collision; reuses its OWN
  G.__YRC.agentRecord = A1; G.__YRC.meterAllowed = true
  const gRun = (p: string, c: string) => (fn(gen, "generatePropertyChapterVideos") ? drive(() => gen.generatePropertyChapterVideos({ brokerageId: B1, agentUserId: U_AGENT, contactId: c, presentationId: p, chapters: [] }, { client: svc() })) : { r: undefined, threw: "generatePropertyChapterVideos absent" })
  const clipRow = (id: string, p: string, key: string, status = "completed"): Row => ({ id, brokerage_id: B1, agent_id: A1, status, video_metadata: { presentation_id: p, idempotency_key: key, plan_covers: [] } })
  T("ai_video_projects").push(clipRow(CLIP_A, P.NA, keysB[0]))
  const before = G.__YRC.videoCalls.length
  const gB = await gRun(P.NB, C.NB)
  check("C2 NEGATIVE (red at base) — seller B's run does NOT reuse seller A's clip, even when A's clip carries B's exact key: B's result never names A's clip and B's chapter is made for B",
    !!gB.r && !(gB.r.videoIds ?? []).includes(CLIP_A) && !(gB.r.deckChapters ?? []).some((d: Row) => d.reused === true) && T("ai_video_projects").some((r) => r.id !== CLIP_A && r.video_metadata?.presentation_id === P.NB) && G.__YRC.videoCalls.length > before, gB.r ?? gB.threw)
  T("ai_video_projects").push(clipRow(uid(), P.NA, keysA[0]))
  const ownId = T("ai_video_projects")[T("ai_video_projects").length - 1].id
  const callsBefore = G.__YRC.videoCalls.length
  const gA = await gRun(P.NA, C.NA)
  check("C2 POSITIVE — seller A's own run reuses A's own existing clip for that chapter (no second paid render for it)", !!gA.r && (gA.r.videoIds ?? []).includes(ownId) && (gA.r.deckChapters ?? []).some((d: Row) => d.reused === true && d.idempotencyKey === keysA[0]), gA.r ?? gA.threw)
  void callsBefore
  const gs = code("lib/video/chapter-video-generator.ts")
  check("C2 NEGATIVE — the reuse lookup is pinned to the presentation (video_metadata->>presentation_id), not the key alone", /video_metadata->>presentation_id/.test(src("lib/video/chapter-video-generator.ts")) && !/\.eq\("video_metadata->>idempotency_key"[^)]*\)\s*\.limit/.test(gs) === true, undefined)
  check("C2 CONTROL — that finder does not match a lookup keyed on the idempotency key alone", !/video_metadata->>presentation_id/.test(stripComments(`.from("ai_video_projects").eq("video_metadata->>idempotency_key", k).limit(5)`)))

  // delivery refuses a clip whose presentation / covers do not match the plan's (pure verdict + driven sends)
  const R = fn(drip, "clipRefusalReason")
  const covers = ["welcome", "market"]
  check("C2 POSITIVE — a clip recorded for this presentation and exactly these covers is admitted (reason null), whatever the order", !!R && R({ presentation_id: P.GOOD, plan_covers: ["market", "welcome"] }, P.GOOD, covers, true) === null, R ? R({ presentation_id: P.GOOD, plan_covers: ["market", "welcome"] }, P.GOOD, covers, true) : "clipRefusalReason absent")
  check("C2 NEGATIVE (red at base) — a clip recorded for ANOTHER presentation is refused; so is one that covers other sections, and a deck-stamped clip that names neither (fail closed)",
    !!R && !!R({ presentation_id: P.FOR, plan_covers: covers }, P.GOOD, covers, true) && !!R({ presentation_id: P.GOOD, plan_covers: ["welcome"] }, P.GOOD, covers, true) && !!R({}, P.GOOD, covers, true) && !!R({ presentation_id: P.GOOD }, P.GOOD, covers, true), undefined)
  check("C2 POSITIVE — a clip made before deck stamps existed (nothing recorded, not stamped) is judged as it always was", !!R && R({}, P.GOOD, covers, false) === null)
  const matCtx: Record<string, Row | null> = {}
  for (const k of ["FOR", "COV", "GOOD"] as PK[]) {
    const m = fn(drip, "materializePresentationSections") ? await drive(() => drip.materializePresentationSections(P[k], svc())) : { r: undefined, threw: "absent" }
    const lead = rowsOf(P[k]).find((r) => r.status === "scheduled")
    matCtx[k] = lead ?? null
    if (!lead) { check(`C2 control — ${k} materialized a lead chapter`, false, m.r ?? m.threw); continue }
    const leadCovers: string[] = lead.body?.plan?.chapter?.covers ?? [lead.section_key]
    const clipId = k === "FOR" ? CLIP_FOR : k === "COV" ? CLIP_COV : CLIP_GOOD
    const clip = T("ai_video_projects").find((r) => r.id === clipId)!
    clip.provider_voice_id = route?.NEUTRAL_STOCK_VOICE_ID ?? null
    clip.video_metadata = k === "FOR" ? { presentation_id: P.GOOD, plan_covers: leadCovers, deck_version: "3" } : k === "COV" ? { presentation_id: P.COV, plan_covers: ["not_this_chapter"], deck_version: "3" } : { presentation_id: P.GOOD, plan_covers: leadCovers, deck_version: "3" }
    lead.scheduled_for = iso(-2)
    lead.body = { ...lead.body, chapter_video: { ai_video_project_id: clipId, chapter_index: 0, chapter_title: "Chapter one", deck_version: "3" } }
  }
  G.__YRC.sends = []
  const tick = await drive(() => drip.deliverDueSections({ probeFetch: SIMULATED_PLAYBACK, now: NOW, decide: deliverAll }, svc()))
  const receiptOf = (k: PK) => rowsOf(P[k]).find((r) => r.section_key === matCtx[k]?.section_key)?.body?.email_delivery
  const mailOf = (k: PK) => G.__YRC.sends.find((x: Row) => x.to === `${k.toLowerCase()}@home.test`)
  const refused = (k: PK) => !!mailOf(k) && receiptOf(k)?.ok === true && receiptOf(k)?.video?.state !== "reel_sent" && receiptOf(k)?.verified_playable !== true && receiptOf(k)?.video?.verified_playable !== true && !receiptOf(k)?.playback?.verified
  check("C2 POSITIVE — control: the seller whose clip is recorded for THIS presentation and chapter gets the clip (reel_sent, playback verified)", !!mailOf("GOOD") && receiptOf("GOOD")?.video?.state === "reel_sent" && receiptOf("GOOD")?.playback?.verified === true, { r: receiptOf("GOOD"), tick: tick.r ?? tick.threw })
  check("C2 NEGATIVE (red at base) — a clip recorded for ANOTHER seller's presentation is not sent: the message goes without it and the receipt claims no video", refused("FOR"), { r: receiptOf("FOR") })
  check("C2 NEGATIVE (red at base) — a clip recorded for different sections than the chapter covers is not sent either", refused("COV"), { r: receiptOf("COV") })

  // ═══ C7 ═══════════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("C7 · on a portal-only plan the carried sections land with their lead chapter")
  {
    const m = await drive(() => drip.materializePresentationSections(P.PORTAL, svc()))
    const all = rowsOf(P.PORTAL)
    const lead = all.find((r) => r.status === "scheduled" && (r.body?.plan?.chapter?.covers ?? []).length > 1)
    const carriedKeys: string[] = lead ? (lead.body.plan.chapter.covers as string[]).filter((k) => k !== lead.section_key) : []
    const carriedRows = () => rowsOf(P.PORTAL).filter((r) => carriedKeys.includes(r.section_key))
    const others = () => rowsOf(P.PORTAL).filter((r) => r.status !== "scheduled" && !carriedKeys.includes(r.section_key) && r.body?.plan?.state === "carried_in_chapter")
    check("C7 POSITIVE — control: a lead chapter carrying other sections exists and they are pending, carried_in_chapter", m.r?.ok === true && !!lead && carriedKeys.length >= 1 && carriedRows().length === carriedKeys.length && carriedRows().every((r) => r.status === "pending"), m.r ?? m.threw)
    if (lead) { lead.channel = "portal"; lead.scheduled_for = iso(-2) }
    G.__YRC.sends = []
    const otherPending = others().length
    const t = await drive(() => drip.deliverDueSections({ probeFetch: SIMULATED_PLAYBACK, now: NOW, decide: deliverAll }, svc()))
    check("C7 POSITIVE (red at base) — the portal-only lead is delivered and its carried sections are delivered with it (none left pending forever)", !!lead && lead.status === "delivered" && carriedRows().every((r) => r.status === "delivered" && !!r.delivered_at), { lead: lead?.status, carried: carriedRows().map((r) => r.status), tick: t.r ?? t.threw })
    check("C7 NEGATIVE — a portal-only chapter sends no e-mail, and only ITS OWN carried sections move (other chapters' carried sections stay pending)", G.__YRC.sends.filter((x: Row) => x.to === "portal@home.test").length === 0 && others().every((r) => r.status === "pending") && others().length === otherPending, { sends: G.__YRC.sends.length, others: others().map((r) => r.status) })
  }
  const dripSrc = code("lib/listing-presentation/section-drip.ts")
  const ixPortal = dripSrc.indexOf("if (!wantsEmail) {"), ixReadCarried = dripSrc.indexOf("readCarriedSections(supabase, s, chapterPlan)")
  check("C7 NEGATIVE — source: the portal-only branch handles carried sections before it continues (no bare `if (!wantsEmail) continue` ahead of the carried-section handling)", ixPortal > 0 && ixReadCarried > ixPortal && !/if \(!wantsEmail\) continue/.test(dripSrc))
  check("C7 CONTROL — that finder sees a bare early continue when one is written", /if \(!wantsEmail\) continue/.test(blankStrings(stripComments("if (!wantsEmail) continue\nconst carried = []"))))

  // ═══ C4 / C3 (the coordinator pool and its settings doors) ════════════════════════════════════════════════════════════════
  const pool = await tryLoad("lib/transactions/tc-pool.ts")
  const oversight = await tryLoad("lib/auth/agent-work-oversight.ts")
  const tca = await tryLoad("app/dashboard/settings/team/tc/tc-actions.ts")
  const L1 = uid(), L2 = uid()
  const U_ADM = uid(), U_ADM2 = uid(), U_OWN = uid(), U_AG1 = uid(), U_AG2 = uid(), U_AGL2 = uid()
  const AG1 = uid(), AG2 = uid(), AGL2 = uid()
  const TC_A = uid(), TC_B = uid(), TC_L2 = uid(), TC_IDLE = uid(), TC_DONE = uid(), TC_LIVE = uid()
  const D1 = uid(), D2 = uid(), D3 = uid(), DL2 = uid(), DCLOSED = uid(), DNEW = uid()
  const usr = (id: string, t: string, loc: string | null): Row => ({ id, brokerage_id: B1, user_type: t, platform_role: null, location_id: loc, team_id: null, first_name: "U", last_name: id.slice(0, 4), email: `u-${id.slice(0, 6)}@example.test` })
  const ag = (id: string, userId: string, loc: string | null): Row => ({ id, user_id: userId, brokerage_id: B1, team_id: null, location_id: loc, is_active: true, created_at: "2026-01-01T00:00:00.000Z" })
  const deal = (id: string, agentId: string, coordinatorId: string | null, over: Row = {}): Row => ({ id, brokerage_id: B1, agent_id: agentId, buyer_agent_id: null, seller_agent_id: null, coordinator_id: coordinatorId, deal_type: "buyer", status: "active", stage: "UNDER_CONTRACT", deleted_at: null, property_address: `${id.slice(0, 4)} Fixture Way`, ...over })
  const asg = (tid: string, cid: string, over: Row = {}): Row => ({ id: uid(), brokerage_id: B1, transaction_id: tid, coordinator_id: cid, is_primary: true, assigned_by: U_ADM, ...over })
  function tcWorld(extra: Record<string, Row[]> = {}): MemClient {
    return memSupabase({
      brokerages: [{ id: B1, plan_tier: "multi_location", billing_metadata: {} }],
      locations: [{ id: L1, brokerage_id: B1, status: "active", name: "Office One", managing_broker_user_id: U_ADM }, { id: L2, brokerage_id: B1, status: "active", name: "Office Two", managing_broker_user_id: U_ADM2 }],
      users: [usr(U_ADM, "broker", L1), usr(U_ADM2, "broker", L2), usr(U_OWN, "broker_owner", null), usr(U_AG1, "agent", L1), usr(U_AG2, "agent", L1), usr(U_AGL2, "agent", L2)],
      agents: [ag(AG1, U_AG1, L1), ag(AG2, U_AG2, L1), ag(AGL2, U_AGL2, L2)],
      transaction_coordinators: [TC_A, TC_B, TC_L2, TC_IDLE, TC_DONE, TC_LIVE].map((id) => ({ id, brokerage_id: B1, user_id: null, display_name: `Coordinator ${id.slice(0, 4)}`, is_active: true, max_active_deals: 5 })),
      transactions: [], transaction_assignments: [], brokerage_settings: [], notifications: [], user_role_assignments: [], organization_members: [], teams: [], agent_action_ledger: [], tenant_policy_versions: [],
      ...extra,
    })
  }
  const asgOf = (tid: string, cid?: string) => T("transaction_assignments").filter((a) => a.transaction_id === tid && (!cid || a.coordinator_id === cid))
  const dealRow = (id: string) => T("transactions").find((t) => t.id === id) ?? {}
  const refuse = (mem: MemClient, table: string, method: string, when: (payload: Row) => boolean): MemClient => {
    const refusal = { data: null, error: { message: "permission denied (fixture)", code: "42501" } }
    const chain: any = new Proxy(function () {}, { get: (_t, k) => (k === "then" ? (res: (v: unknown) => unknown) => res(refusal) : () => chain), apply: () => chain })
    return new Proxy(mem as any, { get: (t, k) => (k === "from" ? (tb: string) => { const b = t.from(tb); return tb !== table ? b : new Proxy(b, { get: (bt, bk) => (bk === method ? (payload: Row) => (when(payload ?? {}) ? chain : bt[bk](payload)) : typeof bt[bk] === "function" ? bt[bk].bind(bt) : bt[bk]) }) } : t[k]) }) as MemClient
  }
  const seat = (userId: string, userType: string) => { G.__YRC.seat = { userId, agentId: null, brokerageId: B1, teamId: null, userType, role: userType, isAuthenticated: true }; G.__YRC.authUser = { id: userId, email: null } }

  section("C4 · ended assignments do not count against max_active_deals (writer and sweep); the writer's order is safe on refusal")
  if (!pool) check("C4 control — the pool module loads", false, "absent")
  else {
    // capacity in the writer: TC_A may hold 2; one live deal named, two live deals whose rows with TC_A are ENDED
    G.__YRC.mem = tcWorld({
      transaction_coordinators: [{ id: TC_A, brokerage_id: B1, user_id: null, display_name: "Coordinator A", is_active: true, max_active_deals: 2 }, { id: TC_B, brokerage_id: B1, user_id: null, display_name: "Coordinator B", is_active: true, max_active_deals: 5 }],
      transactions: [deal(D1, AG1, TC_A), deal(D2, AG1, TC_B), deal(D3, AG1, TC_B), deal(DNEW, AG1, null)],
      transaction_assignments: [asg(D1, TC_A), asg(D2, TC_A, { is_primary: false, ended_at: "2026-11-01T00:00:00.000Z", ended_by: U_ADM }), asg(D3, TC_A, { is_primary: false, ended_at: "2026-11-02T00:00:00.000Z", ended_by: U_ADM })],
    })
    const w1 = await drive(() => pool.writeCoordinatorAssignment(svc(), { brokerageId: B1, transactionId: DNEW, coordinatorId: TC_A, assignedByUserId: U_ADM, enforceCapacity: true }))
    check("C4 POSITIVE (red at base) — a coordinator with one live deal and two ENDED assignments is below a limit of two: the assignment goes through", w1.r?.ok === true && dealRow(DNEW).coordinator_id === TC_A, w1.r ?? w1.threw)
    const w2 = await drive(() => pool.writeCoordinatorAssignment(svc(), { brokerageId: B1, transactionId: D3, coordinatorId: TC_A, assignedByUserId: U_ADM, enforceCapacity: true }))
    check("C4 NEGATIVE — control: a coordinator at two LIVE deals is still refused (at_capacity) and nothing is written for the refused deal", w2.r?.ok === false && w2.r.code === "at_capacity" && dealRow(D3).coordinator_id === TC_B, w2.r ?? w2.threw)

    // the sweep: one pool member whose only other row is ENDED, limit one
    G.__YRC.mem = tcWorld({
      transaction_coordinators: [{ id: TC_A, brokerage_id: B1, user_id: null, display_name: "Coordinator A", is_active: true, max_active_deals: 1 }, { id: TC_B, brokerage_id: B1, user_id: null, display_name: "Coordinator B", is_active: true, max_active_deals: 5 }],
      transactions: [deal(D2, AG1, TC_B), deal(DNEW, AG1, null)],
      transaction_assignments: [asg(D2, TC_A, { is_primary: false, ended_at: "2026-11-01T00:00:00.000Z", ended_by: U_ADM })],
      brokerage_settings: [{ id: uid(), brokerage_id: B1, updated_at: null, settings: { tc_assignment_pools: { pools: { tenant: { method: "workload", members: [{ coordinatorId: TC_A, weight: 1, agentIds: [], dealTypes: [], unavailable: [] }], fallbackCoordinatorId: null } } } } }],
    })
    const sw = await drive(() => pool.applyTcAssignmentPools(svc(), B1, { onDate: "2026-12-09", actor: { kind: "schedule" } }))
    check("C4 POSITIVE (red at base) — the sweep: a pool member whose only other assignment is ENDED is not at their limit of one, so the waiting deal is assigned to them", sw.r?.ok === true && dealRow(DNEW).coordinator_id === TC_A && (sw.r.assigned ?? []).length === 1, sw.r ?? sw.threw)
    G.__YRC.mem.tables.transaction_assignments.push(asg(D2, TC_A, { id: uid(), transaction_id: DNEW }))
    const live2 = await drive(() => pool.writeCoordinatorAssignment(svc(), { brokerageId: B1, transactionId: D2, coordinatorId: TC_A, assignedByUserId: U_ADM, enforceCapacity: true }))
    check("C4 NEGATIVE — control: with a LIVE second deal the same coordinator IS at their limit of one (the ended row did not hide a real load)", live2.r?.ok === false && live2.r.code === "at_capacity", live2.r ?? live2.threw)

    // the writer's order: the end-of-previous step refused
    G.__YRC.mem = tcWorld({ transactions: [deal(D1, AG1, TC_A)], transaction_assignments: [asg(D1, TC_A)] })
    const endRefused = refuse(G.__YRC.mem, "transaction_assignments", "update", (p) => "ended_at" in p)
    const r1 = await drive(() => pool.writeCoordinatorAssignment(endRefused, { brokerageId: B1, transactionId: D1, coordinatorId: TC_B, assignedByUserId: U_ADM, enforceCapacity: false }))
    const liveNow = async () => (await drive(() => oversight.readLiveAssignmentRows(G.__YRC.mem, B1, { transactionIds: [D1] }))).r?.rows ?? []
    const after1 = await liveNow()
    check("C4 NEGATIVE (red at base) — when ending the previous coordinator is refused the answer is a refusal AND the new coordinator already has a live primary row for the column that now names them (no column without a row)",
      r1.r?.ok === false && r1.r.code === "write_refused" && dealRow(D1).coordinator_id === TC_B && after1.some((a: Row) => a.coordinator_id === TC_B && a.is_primary === true), { r1: r1.r ?? r1.threw, col: dealRow(D1).coordinator_id, live: after1 })
    const r2 = await drive(() => pool.writeCoordinatorAssignment(svc(), { brokerageId: B1, transactionId: D1, coordinatorId: TC_B, assignedByUserId: U_ADM, enforceCapacity: false }))
    const after2 = await liveNow()
    check("C4 POSITIVE — the retry is NOT 'already primary' while the previous coordinator's row is still live: it finishes the end (previous ended, one live primary)", r2.r?.ok === true && r2.r.alreadyPrimary === false && after2.length === 1 && after2[0].coordinator_id === TC_B, { r2: r2.r ?? r2.threw, live: after2 })
    const r3 = await drive(() => pool.writeCoordinatorAssignment(svc(), { brokerageId: B1, transactionId: D1, coordinatorId: TC_B, assignedByUserId: U_ADM, enforceCapacity: false }))
    check("C4 POSITIVE — control: once settled, assigning the same coordinator again IS 'already primary'", r3.r?.ok === true && r3.r.alreadyPrimary === true, r3.r ?? r3.threw)

    // the new row refused: nothing moves
    G.__YRC.mem = tcWorld({ transactions: [deal(D1, AG1, TC_A)], transaction_assignments: [asg(D1, TC_A)] })
    const upsertRefused = refuse(G.__YRC.mem, "transaction_assignments", "upsert", () => true)
    const r4 = await drive(() => pool.writeCoordinatorAssignment(upsertRefused, { brokerageId: B1, transactionId: D1, coordinatorId: TC_B, assignedByUserId: U_ADM, enforceCapacity: false }))
    const after4 = await liveNow()
    check("C4 NEGATIVE (red at base) — when recording the new coordinator's row is refused NOTHING moved: the column still names the previous coordinator, whose row is live", r4.r?.ok === false && dealRow(D1).coordinator_id === TC_A && after4.length === 1 && after4[0].coordinator_id === TC_A, { r4: r4.r ?? r4.threw, col: dealRow(D1).coordinator_id, live: after4 })
  }

  section("C3 · update / delete / unassign a coordinator only inside the actor's reach; unassign ENDS the row and clears the column")
  if (!tca || !pool) check("C3 control — the settings doors load", false, "absent")
  else {
    // A tenant-wide scope: with fewer than two ACTIVE offices there is nothing to narrow (resolveRecordGateScope), so the same
    // broker seat resolves "tenant"; with two offices it resolves "offices".
    const world3 = (oneOffice = false) => tcWorld({
      ...(oneOffice ? { locations: [{ id: L1, brokerage_id: B1, status: "active", name: "Office One", managing_broker_user_id: U_ADM }] } : {}),
      transactions: [deal(D1, AG1, TC_A), deal(DL2, AGL2, TC_L2), deal(DCLOSED, AG1, TC_DONE, { status: "closed", stage: "CLOSED" }), deal(D2, AG1, TC_LIVE)],
      transaction_assignments: [asg(D1, TC_A), asg(DL2, TC_L2), asg(DCLOSED, TC_DONE), asg(D2, TC_LIVE)],
    })
    const upd = (id: string) => tca.updateTransactionCoordinator(id, { displayName: "Renamed", maxActiveDeals: 7, isActive: true })
    const nameOf = (id: string) => T("transaction_coordinators").find((c) => c.id === id)?.display_name
    const liveRows = async (tid: string) => (await drive(() => oversight.readLiveAssignmentRows(G.__YRC.mem, B1, { transactionIds: [tid] }))).r?.rows ?? []

    // update
    G.__YRC.mem = world3(); seat(U_ADM, "broker")
    const uOwn = await drive(() => upd(TC_A))
    check("C3 POSITIVE — an office broker updates a coordinator whose every deal is in their office", uOwn.r?.success === true && nameOf(TC_A) === "Renamed", uOwn.r ?? uOwn.threw)
    const uOther = await drive(() => upd(TC_L2))
    check("C3 NEGATIVE (red at base) — the same broker cannot update a coordinator who holds the other office's deal; nothing changes", uOther.r?.success !== true && nameOf(TC_L2) !== "Renamed", uOther.r ?? uOther.threw)
    const uIdle = await drive(() => upd(TC_IDLE))
    check("C3 NEGATIVE (red at base) — nor a coordinator who holds no deal in their offices (a roster row is tenant-wide)", uIdle.r?.success !== true && nameOf(TC_IDLE) !== "Renamed", uIdle.r ?? uIdle.threw)
    G.__YRC.mem = world3(true); seat(U_ADM, "broker")
    const uAdmin = await drive(() => upd(TC_IDLE))
    check("C3 POSITIVE — control: a tenant-wide admin updates any coordinator", uAdmin.r?.success === true && nameOf(TC_IDLE) === "Renamed", uAdmin.r ?? uAdmin.threw)

    // unassign
    G.__YRC.mem = world3(); seat(U_ADM, "broker")
    const aOwn = asgOf(D1, TC_A)[0], aOther = asgOf(DL2, TC_L2)[0]
    const unOther = await drive(() => tca.unassignTransactionFromCoordinator(aOther.id))
    check("C3 NEGATIVE (red at base) — an office broker cannot unassign the other office's deal: the row is untouched and the column still names its coordinator", unOther.r?.success !== true && asgOf(DL2, TC_L2).length === 1 && !asgOf(DL2, TC_L2)[0]?.ended_at && dealRow(DL2).coordinator_id === TC_L2, unOther.r ?? unOther.threw)
    const unOwn = await drive(() => tca.unassignTransactionFromCoordinator(aOwn.id))
    const kept = asgOf(D1, TC_A)[0]
    check("C3 POSITIVE (red at base) — unassigning their own office's deal ENDS the assignment (row kept, ended_at set, ended_by the broker, not primary) and the coordinator no longer reads as live on the deal",
      unOwn.r?.success === true && !!kept && !!kept.ended_at && kept.ended_by === U_ADM && kept.is_primary === false && (await liveRows(D1)).length === 0, { r: unOwn.r ?? unOwn.threw, kept })
    check("C3 NEGATIVE (red at base) — the deal's coordinator_id no longer names the unassigned coordinator (they do not keep access through the column)", dealRow(D1).coordinator_id == null, dealRow(D1))
    const unAgain = await drive(() => tca.unassignTransactionFromCoordinator(aOwn.id))
    check("C3 NEGATIVE — unassigning an already-ended assignment is refused (nothing to end), not reported as a success", unAgain.r?.success !== true, unAgain.r ?? unAgain.threw)
    G.__YRC.mem = world3(true); seat(U_ADM, "broker")
    const unAdmin = await drive(() => tca.unassignTransactionFromCoordinator(asgOf(DL2, TC_L2)[0]?.id))
    check("C3 POSITIVE — control: a tenant-wide admin ends any office's assignment", unAdmin.r?.success === true && !!asgOf(DL2, TC_L2)[0]?.ended_at && dealRow(DL2).coordinator_id == null, unAdmin.r ?? unAdmin.threw)

    // the column is cleared only when it still names THIS coordinator
    G.__YRC.mem = tcWorld({ transactions: [deal(D1, AG1, TC_B)], transaction_assignments: [asg(D1, TC_A, { is_primary: false })] }); seat(U_ADM, "broker")
    const helper = await drive(() => tca.unassignTransactionFromCoordinator(asgOf(D1, TC_A)[0]?.id))
    check("C3 NEGATIVE — ending a HELPER's row leaves the deal's primary coordinator in place (the column is cleared only where it names the unassigned coordinator)", helper.r?.success === true && dealRow(D1).coordinator_id === TC_B && !!asgOf(D1, TC_A)[0]?.ended_at, { r: helper.r ?? helper.threw, col: dealRow(D1).coordinator_id })

    // delete
    G.__YRC.mem = world3(true); seat(U_ADM, "broker")
    const delLive = await drive(() => tca.deleteTransactionCoordinator(TC_LIVE))
    check("C3 NEGATIVE (red at base) — a coordinator who still holds a LIVE deal cannot be deleted (reassign first): the coordinator, their row and the deal's column are untouched", delLive.r?.success !== true && T("transaction_coordinators").some((c) => c.id === TC_LIVE) && asgOf(D2, TC_LIVE).length === 1 && dealRow(D2).coordinator_id === TC_LIVE, delLive.r ?? delLive.threw)
    const delDone = await drive(() => tca.deleteTransactionCoordinator(TC_DONE))
    check("C3 POSITIVE (red at base) — a coordinator holding only a finished deal is deleted AND the finished deal's coordinator_id no longer dangles", delDone.r?.success === true && !T("transaction_coordinators").some((c) => c.id === TC_DONE) && asgOf(DCLOSED).length === 0 && dealRow(DCLOSED).coordinator_id == null, { r: delDone.r ?? delDone.threw, col: dealRow(DCLOSED).coordinator_id })
    G.__YRC.mem = world3(); seat(U_ADM, "broker")
    const TC_DONE2 = uid(), DCL2 = uid()
    G.__YRC.mem.tables.transaction_coordinators.push({ id: TC_DONE2, brokerage_id: B1, user_id: null, display_name: "Finished elsewhere", is_active: true, max_active_deals: 5 })
    G.__YRC.mem.tables.transactions.push(deal(DCL2, AGL2, TC_DONE2, { status: "closed", stage: "CLOSED" }))
    G.__YRC.mem.tables.transaction_assignments.push(asg(DCL2, TC_DONE2))
    const delOther = await drive(() => tca.deleteTransactionCoordinator(TC_DONE2))
    check("C3 NEGATIVE (red at base) — an office broker cannot delete a coordinator whose only (finished) deal is the OTHER office's; coordinator, row and column untouched", delOther.r?.success !== true && T("transaction_coordinators").some((c) => c.id === TC_DONE2) && asgOf(DCL2).length === 1 && dealRow(DCL2).coordinator_id === TC_DONE2, delOther.r ?? delOther.threw)
    const delIdle = await drive(() => tca.deleteTransactionCoordinator(TC_IDLE))
    check("C3 NEGATIVE (red at base) — nor a roster row that holds no deal of theirs", delIdle.r?.success !== true && T("transaction_coordinators").some((c) => c.id === TC_IDLE), delIdle.r ?? delIdle.threw)
    const tcsrc = code("app/dashboard/settings/team/tc/tc-actions.ts")
    const unassignBody = tcsrc.slice(tcsrc.indexOf("export async function unassignTransactionFromCoordinator"), tcsrc.indexOf("COORDINATOR POOLS") > 0 ? tcsrc.indexOf("COORDINATOR POOLS") : undefined)
    check("C3 NEGATIVE — source: unassign no longer hard-deletes a junction row", unassignBody.length > 0 && !/\.delete\(/.test(unassignBody) && /endCoordinatorAssignment\(/.test(unassignBody))
    check("C3 CONTROL — that finder sees a hard delete when one is written", /\.delete\(/.test(blankStrings(stripComments(`await supabase.from("transaction_assignments").delete().eq("id", x)`))))
  }

  // ═══ C5 ═══════════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("C5 · caller metadata cannot override the fields the action layer judged")
  {
    const L = await tryLoad("lib/seller-decision-governance/decision-logger.ts")
    const LST = uid()
    G.__YRC.mem = memSupabase({ listings: [{ id: LST, brokerage_id: B1 }], activities: [] }, { uuidIds: true })
    const lastMeta = () => T("activities")[T("activities").length - 1]?.metadata ?? {}
    const forged = { to_state: "SELLER_FORGED", from_state: "SELLER_FORGED", override_flag: true, override_reason: "forged", authority_role: "broker_owner", approved_by_role: "broker_owner", quality_score: 999, reversal_reason: "forged", days_remaining: 999, note: "kept" }
    const t = L ? await drive(() => L.logDecisionTransition({ listing_id: LST, from_state: "SELLER_A", to_state: "SELLER_B", authority_role: "agent", override_flag: false, metadata: forged }, svc())) : { r: undefined, threw: "absent" }
    const m1 = lastMeta()
    check("C5 NEGATIVE (red at base) — a transition row keeps the judged to_state / from_state / override_flag / override_reason / authority_role whatever the caller's metadata says", t.r?.ok === true && m1.to_state === "SELLER_B" && m1.from_state === "SELLER_A" && m1.override_flag === false && m1.authority_role === "agent" && m1.override_reason !== "forged", { r: t.r ?? t.threw, m1 })
    check("C5 POSITIVE — the caller's other metadata is still recorded on the row", m1.note === "kept")
    const q = L ? await drive(() => L.logCMAQualityVerified({ listing_id: LST, comparable_count: 5, oldest_comparable_months: 3, max_radius_miles: 1, quality_score: 80, approved_by_role: "agent", metadata: forged }, svc())) : { r: undefined, threw: "absent" }
    const m2 = lastMeta()
    check("C5 NEGATIVE (red at base) — a CMA quality row keeps the judged score and approver role", q.r?.ok === true && m2.quality_score === 80 && m2.approved_by_role === "agent" && m2.note === "kept", { r: q.r ?? q.threw, m2 })
    const rv = L ? await drive(() => L.logDecisionReversal({ listing_id: LST, from_state: "SELLER_A", reversal_reason: "real reason", authority_role: "broker", metadata: forged }, svc())) : { r: undefined, threw: "absent" }
    const m3 = lastMeta()
    check("C5 NEGATIVE (red at base) — a reversal row keeps the judged reason, state and role", rv.r?.ok === true && m3.reversal_reason === "real reason" && m3.from_state === "SELLER_A" && m3.authority_role === "broker", { r: rv.r ?? rv.threw, m3 })
    const ns = L ? await drive(() => L.logNetSheetEvent({ listing_id: LST, event_type: "generated", days_remaining: 12, validity_days: 30, metadata: forged }, svc())) : { r: undefined, threw: "absent" }
    const m4 = lastMeta()
    check("C5 NEGATIVE (red at base) — a net-sheet row keeps the judged days_remaining / validity_days", ns.r?.ok === true && m4.days_remaining === 12 && m4.validity_days === 30, { r: ns.r ?? ns.threw, m4 })
    const act = src("app/actions/seller-decision-governance.ts")
    const cmaCall = act.slice(act.indexOf("logCMAQualityVerified({"), act.indexOf("logCMAQualityVerified({") + 240)
    check("C5 NEGATIVE (red at base) — source: logCMAQuality stamps approved_by_role from the session's seat AFTER the caller's input, and the input type no longer offers it",
      /\.\.\.input,\s*approved_by_role:\s*auth\.caller\.userType/.test(cmaCall) && !/export async function logCMAQuality\(input: \{[^}]*approved_by_role/s.test(code("app/actions/seller-decision-governance.ts")), cmaCall)
    check("C5 CONTROL — that finder rejects the old shape (input spread with no session role after it)", !/\.\.\.input,\s*approved_by_role:\s*auth\.caller\.userType/.test("logCMAQualityVerified({ ...input, metadata: x }, plan.client)"))
    const lg = code("lib/seller-decision-governance/decision-logger.ts")
    const spreadLast = [...lg.matchAll(/metadata: \{([^}]*)\}/g)].filter((m) => /\.\.\.event\.metadata/.test(m[1])).filter((m) => /\.\.\.event\.metadata\s*,?\s*$/.test(m[1].trim()))
    check("C5 NEGATIVE — source: no logger puts `...event.metadata` last in a metadata literal", spreadLast.length === 0, spreadLast.length)
    check("C5 CONTROL — that finder sees a spread-last literal when one is written", [...blankStrings(stripComments("metadata: {\n a: event.a,\n ...event.metadata,\n },")).matchAll(/metadata: \{([^}]*)\}/g)].some((m) => /\.\.\.event\.metadata\s*,?\s*$/.test(m[1].trim())))
  }

  // ═══ C9 ═══════════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("C9 · duplicate payables: two non-agent payables on one side are duplicates only when they record the same figures")
  {
    const pol = await tryLoad("lib/finance/commission-leak-policy.ts")
    const facts = (payables: Row[]): Row => ({ now: new Date(), unreadable: [], deal: { status: "closed", stage: "CLOSED", closeDate: new Date(Date.now() - 2 * DAY).toISOString(), dealRate: 2.5, finalSource: null }, payables, rateResolvedFrom: "deal", cda: null, referralObligations: [], referralLinesLive: 0, approvedAdjustments: [], zeroFee: null })
    const pay = (agentId: string | null, side: string, gross: number, over: Row = {}): Row => ({ id: uid(), agentId, side, status: "pending", gross, ...over })
    const dup = (p: Row[]) => (pol && pol.judgeClosedDealCommission(facts(p)).findings as Row[]).some((f: Row) => f.kind === "duplicate_payable")
    const A = uid()
    check("C9 NEGATIVE (red at base) — a referral and a transaction fee (no agent, the same side, different amounts) are NOT duplicates and freeze nothing", !!pol && dup([pay(null, "buyer", 500), pay(null, "buyer", 250)]) === false, pol ? pol.judgeClosedDealCommission(facts([pay(null, "buyer", 500), pay(null, "buyer", 250)])) : "absent")
    check("C9 POSITIVE — two non-agent payables that record the SAME figures on one side are duplicates", !!pol && dup([pay(null, "buyer", 500), pay(null, "buyer", 500)]) === true)
    check("C9 POSITIVE — control: the same agent twice on one side is a duplicate (the old rule still fires)", !!pol && dup([pay(A, "buyer", 500), pay(A, "buyer", 250)]) === true)
    check("C9 NEGATIVE — an agent and a non-agent payable on one side are not duplicates, and the same agent on two sides is not either", !!pol && dup([pay(A, "buyer", 500), pay(null, "buyer", 500)]) === false && dup([pay(A, "buyer", 500), pay(A, "seller", 500)]) === false)
  }

  // ═══ C10 ══════════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("C10 · the reaper reads every closed-equivalent deal in pages; an exception's deadline anchors on its first detection")
  {
    const reaper = await tryLoad("lib/finance/commission-leak-reaper.ts")
    const pol = await tryLoad("lib/finance/commission-leak-policy.ts")
    const day = (offset: number) => new Date(NOW.getTime() + offset * DAY).toISOString().slice(0, 10)
    const mk = (status: string, stage: string, closedDaysAgo: number): Row => ({ id: uid(), brokerage_id: B1, status, stage, close_date: day(-closedDaysAgo), agent_id: A1 })
    const deals = [mk("closed", "CLOSED", 1), mk("closed", "CLOSED", 2), mk("funded", "CLOSED", 3), mk("pending", "CLOSED", 4), mk("closed", "CLOSED", 5), mk("lost", "LOST", 2), mk("active", "UNDER_CONTRACT", 2), mk("closed", "CLOSED", 400)]
    G.__YRC.mem = memSupabase({ transactions: deals, agent_commissions: [], agent_action_ledger: [] }, { uuidIds: true, stampCreatedAt: true })
    const reap = (o: Row) => (reaper ? drive(() => reaper.reapCommissionLeaks(B1, svc(), { now: NOW, ...o })) : { r: undefined, threw: "absent" })
    const r1 = await reap({ limit: 2 })
    check("C10 POSITIVE (red at base) — with a page of two the reaper still reads every closed-equivalent deal in the lookback: closed, funded and stage-CLOSED (4 ... 5 deals), not the open, lost or too-old ones", r1.r?.scanned === 5, r1.r ?? r1.threw)
    const r2 = await reap({ limit: 2 })
    check("C10 POSITIVE — the read is deterministic (the same world gives the same scan)", r2.r?.scanned === r1.r?.scanned)
    const r3 = await reap({ limit: 2, maxPages: 1 })
    check("C10 NEGATIVE — a run cut short by its page cap SAYS so (truncated), never reports a clean full scan", r3.r?.truncated === true && r3.r.scanned < 5, r3.r ?? r3.threw)
    check("C10 CONTROL — the closed-equivalent vocabulary the reaper reads is the judge's own (closed + funded)", !!pol && pol.CLOSED_STATUSES instanceof Set && pol.CLOSED_STATUSES.has("closed") && pol.CLOSED_STATUSES.has("funded"))

    // the deadline
    const U_FIN = uid(), U_COMP = uid(), AA = uid(), DEXC = uid()
    const mkWorld = (payables: Row[]) => memSupabase({
      brokerages: [{ id: B1, name: "Harbor Realty", offers_cda: false, plan_tier: "brokerage", subscription_status: "active" }],
      users: [{ id: U_FIN, brokerage_id: B1, user_type: "broker", email: "fin@example.test", platform_role: null, location_id: null }, { id: U_COMP, brokerage_id: B1, user_type: "compliance_officer", email: "c@example.test", platform_role: null, location_id: null }],
      agents: [{ id: AA, user_id: U_AGENT, brokerage_id: B1, team_id: null, is_active: true }],
      transactions: [{ id: DEXC, brokerage_id: B1, agent_id: AA, stage: "CLOSED", status: "closed", close_date: day(-40), purchase_price: 400000, commission_percentage: 2.5, property_address: "9 Harbor Way" }],
      agent_commissions: payables, agent_action_ledger: [], notifications: [], manager_signals: [], transaction_tasks: [], transaction_documents: [], closing_disclosure_agreement: [], commission_distributions: [], commission_calculations: [], teams: [], transaction_coordinators: [], referrals: [], commission_adjustments: [], listing_agreements: [], buyer_broker_agreements: [],
    }, { uuidIds: true, stampCreatedAt: true, unique: { agent_action_ledger: [["idempotency_key"]] } })
    G.__YRC.mem = mkWorld([])
    const RES = pol?.COMMISSION_EXCEPTION_RESOLUTION_DAYS ?? 7
    const reapAt = (offsetDays: number) => (reaper ? drive(() => reaper.reapCommissionLeaks(B1, svc(), { now: new Date(NOW.getTime() + offsetDays * DAY) })) : { r: undefined, threw: "absent" })
    const raises = () => T("agent_action_ledger").filter((r) => r.action === "finance.commission_exception.raise" && r.subject_id === DEXC)
    const escalations = () => T("agent_action_ledger").filter((r) => r.action === "finance.commission_exception.escalate" && r.subject_id === DEXC)
    await reapAt(0)
    const first = raises()[0]
    // the signature changes (a blank payable appears): a NEW record, which must keep the first detection's deadline
    T("agent_commissions").push({ id: uid(), brokerage_id: B1, transaction_id: DEXC, agent_id: AA, status: "pending", gross_commission: null, agent_commission: null, net_to_agent: null })
    await reapAt(RES + 2)
    const second = raises()[raises().length - 1]
    check("C10 POSITIVE — control: the first detection raised an exception with a deadline; a changed signature raised a second record", !!first?.detail?.deadline && raises().length === 2 && first.detail.signature !== second?.detail?.signature, { raises: raises().map((r) => [r.detail?.signature, r.detail?.deadline]) })
    check("C10 NEGATIVE (red at base) — the flapped signature's record INHERITS the first detection's deadline (it does not start a fresh clock)", !!second && second.detail?.deadline === first?.detail?.deadline, { first: first?.detail?.deadline, second: second?.detail?.deadline })
    await reapAt(RES + 3)
    check("C10 POSITIVE (red at base) — past the first detection's deadline the exception ESCALATES (once), though its signature had changed on the way", escalations().length === 1, { esc: escalations().length })
    await reapAt(RES + 4)
    check("C10 NEGATIVE — a later run does not escalate it a second time", escalations().length === 1, { esc: escalations().length })
    const rs = code("lib/finance/commission-leak-reaper.ts")
    check("C10 NEGATIVE — source: the deadline is taken from the open exception whatever its signature (not only when the signature is the same)", /const deadline = history\.openRaise\?\.deadline/.test(rs) && !/sameOpen && history\.openRaise!\.deadline \?/.test(rs))
    check("C10 CONTROL — that finder rejects the old same-signature-only form", !/const deadline = history\.openRaise\?\.deadline/.test("const deadline = sameOpen && history.openRaise!.deadline ? history.openRaise!.deadline : x"))
  }

  // ═══ C11 ══════════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("C11 · a refused closed-deal correction is not reported as a concurrent change")
  {
    const tx = code("app/actions/transactions.ts")
    const ts = src("app/actions/transactions.ts")
    const i = ts.indexOf("(moved ?? []).length !== 1")
    const block = i > 0 ? ts.slice(i, ts.indexOf("appendDealCorrection(", i)) : ""
    check("C11 NEGATIVE (red at base) — source: when the correction's write matches zero rows the version is RE-READ (tenant-pinned, service client) before anything is said about a concurrent change",
      /readDealRecord\(svc, gate\.brokerageId, transactionId\)/.test(block) && /updated_at \?\? ""\) === expected/.test(block), block.slice(0, 300))
    check("C11 NEGATIVE — an unchanged version answers 'refused' (the seat may not write), a moved version answers 'changed since you opened it'; both say nothing was changed",
      /not permitted to change this closed deal's record/.test(block) && /changed since you opened it/.test(block) && (block.match(/Nothing was changed/g) ?? []).length >= 2, undefined)
    check("C11 CONTROL — that finder rejects the old shape (a bare zero-row check answering 'changed since')", !/readDealRecord\(svc, gate\.brokerageId, transactionId\)/.test(`if ((moved ?? []).length !== 1) return { success: false, error: "The deal changed since you opened it" }`))
    check("C11 NEGATIVE — no permission was widened: the correction's write is still on the act-as seam's client (wc.db), and the refused branch only RE-READS (no write)", /await wc\.db\.from\("transactions"\)\.update\(\{ \.\.\.after, updated_at: stamped \}\)/.test(ts) && block.length > 0 && !/\.update\(/.test(block))
  }

  console.log(`\n${passed} passed, ${failed} failed`)
  if (failed) console.log("FAILED:\n  " + fails.join("\n  "))
  console.log(failed === 0 ? `WAVE159_YRC_PASS ${passed}/0` : "WAVE159_YRC_FAIL")
  console.log("BLIND SPOTS:")
  console.log("  - SIMULATED: in-memory database (no row security, no CHECK, no FK); providers, the model, the e-mail dispatch and the video renderer are counted stubs; playback is the probe over SIMULATED bytes.")
  console.log("  - C11 is proven by source (updateTransaction needs the full act-as write seam and a caller client that row security would refuse — the in-memory database has no row security to produce the zero-row refusal).")
  console.log("  - C3 reach for update / delete is: tenant-wide scope, or an office/team scope that holds the coordinator's EVERY deal (and at least one). Pre-m1415 (no ended_at) unassign demotes the row (the live read treats a non-primary row as ended there); not driven here.")
  console.log("  - C10 pages are bounded (limit x maxPages, default 200 x 10): a lookback with more closed deals than that reports truncated and the rest wait for a later run. agent_commissions records no payee type, so C9 keys non-agent payables by their recorded figures.")
  console.log("  - C14 / C15 are report-only (see the lane report).")
  process.exit(failed === 0 ? 0 : 1)
}
main()
