#!/usr/bin/env tsx
/**
 * scripts/wave159-p-guard.ts — wave 159, lane 159P (resume, owner ruling OC-31: "duplicate code needs to be merged").
 *
 * Each section proves one MERGE: a duplicate module was folded onto its survivor, and the survivor now does everything the
 * duplicate did. Each drives the behaviour the deleted module's callers relied on THROUGH THE SURVIVOR, checks the deleted
 * file is gone, and checks a tombstone names the survivor. Every absence check carries a positive control.
 *
 *   §1  workflow control-flow steps — lib/workflow/adapters/{wait,condition}.ts → lib/workflow/adapters/index.ts
 *   §2  buyer milestone producers   — lib/agents/tour-followup-producer.ts → lib/agents/buyer-welcome-producer.ts
 *   §3  stale-run rule              — lib/workflow-orchestrator/stale-run-policy.ts → lib/video/video-pipeline-reaper-policy.ts
 *   §4  ffmpeg meter                — lib/podcast/episode-audio-measure.ts + lib/video/tv-spot-measure.ts → lib/remotion/music-mixer.ts
 *   §5  one import path             — app/ and lib/ import each kernel and external function from its defining module, never
 *                                     through the two barrels (lib/kernel/index.ts, lib/external/index.ts), and every re-pointed
 *                                     name is the SAME export the barrel handed out
 *   §6  global-settings read        — app/actions/settings/get-global-settings.ts → app/actions/settings/global-settings-actions.ts
 *   §7  notification-rule toggle    — app/actions/settings/update-notification-rules.ts → app/actions/settings/manage-notification-rules.ts
 *
 * SIMULATED, and labelled where it runs: the AI copy writer and the client-message gate (§2), the kernel settings read and the
 * kernel rule writes (§6, §7), the action ledger (§6, §7) and the session seam (§6, §7) are in-process stand-ins that record
 * what they were handed. The database is the in-memory client (scripts/in-memory-supabase.ts). §4 runs the REAL bundled
 * ffmpeg on bytes it generates. No network, no provider, no live database.
 *
 * Run: npx tsx scripts/wave159-p-guard.ts   (last line: W159P_EXIT=<0|1>)
 */
import { createRequire, registerHooks } from "node:module"
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, relative } from "node:path"
import { pathToFileURL } from "node:url"
import { spawnSync } from "node:child_process"
import ts from "typescript"
import { memSupabase, type MemClient } from "./in-memory-supabase"
import { stripComments } from "./strip-comments"

const ROOT = process.env.W159P_ROOT || process.cwd()
let passed = 0, failed = 0
const fails: string[] = []
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; console.log(`  ✓ ${name}`) } else { failed++; fails.push(name); console.log(`  ✗ ${name}${detail === undefined ? "" : ` — ${JSON.stringify(detail)?.slice(0, 400)}`}`) }
}
const section = (s: string) => console.log(`\n═══ ${s} ═══`)
const raw = (f: string): string => { const p = join(ROOT, f); return existsSync(p) ? readFileSync(p, "utf8") : "" }
const gone = (f: string) => !existsSync(join(ROOT, f))
/** A tombstone is a COMMENT naming the deleted path in a file that still exists (raw read on purpose: it is a comment). */
const tombstoneFor = (deleted: string, survivor: string) => raw(survivor).includes(deleted)

// ═══ module seams ═══════════════════════════════════════════════════════════════════════════════════════════════════════
type G = {
  svc: MemClient | null
  gen: Array<Record<string, unknown>>
  proposals: Array<Record<string, unknown>>
  actCtx: Record<string, unknown>
  writeCtx: Record<string, unknown>
  kernelGs: Array<Record<string, unknown>>
  gsThrow: boolean
  ledger: Array<Record<string, any>>
  ruleWrites: Array<{ op: string; params: Record<string, unknown> }>
}
const W = ((globalThis as any).__W159P = { svc: null, gen: [], proposals: [], actCtx: {}, writeCtx: {}, kernelGs: [], gsThrow: false, ledger: [], ruleWrites: [] }) as G

const REPLACE: Record<string, string> = {
  "lib/supabase/service.ts": "export const createServiceClient = () => globalThis.__W159P.svc",
  // SIMULATED — the AI copy writer: records what it was asked and answers with the caller's own deterministic fallback.
  "lib/agents/generate-client-message.ts": "export async function generateClientMessage(i){ globalThis.__W159P.gen.push(i); return i.fallback }",
  // SIMULATED — the client-message gate: records the proposal and writes the row the idempotency read looks for.
  "lib/agents/agent-client-messages.ts": "export async function proposeClientMessage(p, db){ globalThis.__W159P.proposals.push(p); const { error } = await db.from('agent_client_messages').insert({ brokerage_id: p.brokerageId, entity_type: p.entityType, entity_id: p.entityId, recipient_contact_id: p.recipientContactId, status: 'proposed', agent_kind: p.agentKind, audience: p.audience, channel: p.channel, subject: p.subject, body: p.body }); return { ok: !error } }",
  // SIMULATED — the act-as seam: the proof sets the session each case runs under.
  "lib/platform/acting-context.ts": "export async function resolveActingContext(){ return globalThis.__W159P.actCtx }; export async function resolveWriteContext(){ return globalThis.__W159P.writeCtx }",
  // SIMULATED — the kernel's brokerage-scoped settings read (records its arguments; throws on demand).
  "lib/kernel/global-settings.ts": "export async function getGlobalSettings(p){ globalThis.__W159P.kernelGs.push(p); if (globalThis.__W159P.gsThrow) throw new Error('kernel read failed'); return { id: 'gs-1', brokerage_id: 'b-1', app_name: 'Acme Realty' } }; export async function updateGlobalSettings(){ throw new Error('not driven') }",
  "lib/auth/resolve-user-role.ts": "export async function resolveTenantAdmin(){ return { ok: true, isTenantAdmin: true } }",
  // SIMULATED — the action ledger: records the receipt's metadata and runs the act.
  "lib/kernel/action-ledger.ts": "export async function ledgerSessionAction(m, fn){ globalThis.__W159P.ledger.push(m); return await fn() }; export function resultFamily(x){ return x }",
  // SIMULATED — the kernel rule writes: record what they were handed.
  "lib/kernel/notification-rules.ts": "const w = (op) => async (p) => { globalThis.__W159P.ruleWrites.push({ op, params: p }); return op === 'create' ? { id: 'rule-new' } : undefined }; export const createNotificationRule = w('create'); export const updateNotificationRule = w('update'); export const deleteNotificationRule = w('delete'); export const listNotificationRules = async () => []",
  "lib/kernel/experiments.ts": "export const EXPERIMENTS_POLICY_KEY = 'experiments'; export function experimentLedgerDetail(){ return {} }",
}
const BY_SPEC: Record<string, string> = {
  "server-only": "export {}",
  "next/cache": "export function revalidatePath(){}; export function revalidateTag(){}",
}
const dataUrl = (c: string) => `data:text/javascript,${encodeURIComponent(c)}`
const realUrl = (rel: string) => pathToFileURL(join(ROOT, rel)).href
function aliasPath(rel: string): string | null {
  for (const c of [rel, `${rel}.ts`, `${rel}.tsx`, `${rel}/index.ts`, `${rel}/index.tsx`]) {
    const p = join(ROOT, c)
    if (existsSync(p) && !statSync(p).isDirectory()) return p
  }
  return null
}
/** The channel adapters other than the two control-flow steps do real work; §1 only needs their registration, so each is
 *  replaced by an inert adapter carrying the same exported names (read from the real file). */
const ADAPTER_DIR = realUrl("lib/workflow/adapters/")
function inertAdapters(fileUrl: string): string {
  const src = readFileSync(new URL(fileUrl), "utf8")
  const names = [...src.matchAll(/^export\s+const\s+(\w+)\s*(?::\s*\w+)?\s*=/gm)].map((m) => m[1])
  return names.map((n) => `export const ${n} = { channel: ${JSON.stringify(`inert:${n}`)}, async execute(){ return { status: "error", providerKey: "inert" } } }`).join("\n")
}
registerHooks({
  resolve(spec: string, ctx: any, next: any) {
    if (BY_SPEC[spec] !== undefined) return { url: dataUrl(BY_SPEC[spec]), shortCircuit: true }
    const aliased = spec.startsWith("@/") ? aliasPath(spec.slice(2)) : null
    const r = aliased ? { url: pathToFileURL(aliased).href, shortCircuit: true } : next(spec, ctx)
    const url = String(r.url ?? "").split("?")[0]
    const rep = Object.keys(REPLACE).find((k) => url === realUrl(k))
    if (rep) return { url: dataUrl(REPLACE[rep]), shortCircuit: true }
    if (url.startsWith(ADAPTER_DIR) && !url.endsWith("/index.ts")) return { url: dataUrl(inertAdapters(url)), shortCircuit: true }
    return r
  },
})
const load = async (p: string): Promise<any> => { try { return await import(pathToFileURL(join(ROOT, p)).href) } catch (e) { return { __loadError: (e as Error).message } } }
const quiet = async <T>(fn: () => Promise<T>): Promise<T> => {
  const e = console.error, w = console.warn
  console.error = () => {}; console.warn = () => {}
  try { return await fn() } finally { console.error = e; console.warn = w }
}

// ═══ §1 ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════
async function s1() {
  section("§1 · wait + condition: ONE control-flow adapter, registered for both channels (lib/workflow/adapters/index.ts)")
  check("the two duplicate files are gone", gone("lib/workflow/adapters/wait.ts") && gone("lib/workflow/adapters/condition.ts"))
  check("the survivor's tombstone names both deleted files", tombstoneFor("lib/workflow/adapters/wait.ts", "lib/workflow/adapters/index.ts") && tombstoneFor("lib/workflow/adapters/condition.ts", "lib/workflow/adapters/index.ts"))
  const regSrc = stripComments(raw("lib/workflow/adapters/index.ts"))
  check("both registrations keep a literal channel key (the text contract scripts/step-palette-consolidation-simulator.ts reads)", /channel:\s*"wait"/.test(regSrc) && /channel:\s*"condition"/.test(regSrc))
  const m = await load("lib/workflow/adapters/index.ts")
  if (m.__loadError) { check("the adapter registry loads", false, m.__loadError); return }
  const reg = m.registry
  check("both channels are registered", reg.has("wait") && reg.has("condition"), reg.registeredChannels?.())
  const ctx = { contact: null, step: {}, brokerageId: "b-1" } as never
  // What the deleted files returned, verbatim: { status: "sent", providerKey: <channel> } and nothing else.
  for (const ch of ["wait", "condition"]) {
    const r = await reg.dispatch(ch, ctx)
    check(`dispatch("${ch}") answers exactly what the deleted ${ch}.ts answered: { status: "sent", providerKey: "${ch}" }`, JSON.stringify(r) === JSON.stringify({ status: "sent", providerKey: ch }), r)
  }
  const none = await reg.dispatch("no_such_channel", ctx)
  check("POSITIVE CONTROL: an unregistered channel is refused by the same registry (the dispatch above was a real lookup)", none.status === "error" && /No adapter registered/.test(none.error ?? ""), none)
  check("the registry still registers every other channel it did (the inert stand-ins prove the imports were kept)", ["email", "sms", "in_app", "ai_call", "commission_video"].every((c) => reg.has(c)) || reg.registeredChannels().filter((c: string) => c.startsWith("inert:")).length >= 18, reg.registeredChannels())
}

// ═══ §2 ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════
const B1 = "b0000159-0000-4000-8000-000000000001", B2 = "b0000159-0000-4000-8000-000000000002"
const C1 = "c0000159-0000-4000-8000-000000000001", A1 = "a0000159-0000-4000-8000-000000000001", U1 = "u0000159-0000-4000-8000-000000000001"
/** The deleted tour producer's literals and the welcome producer's, copied from the files as they stood before the merge. */
const MILESTONES = {
  tour: {
    run: "produceTourFollowUp", entityType: "tour_followup", subject: "Now that you've toured — your next steps",
    purpose: "Follow up warmly after the buyer finished touring homes, and offer concrete next steps to keep their search moving.",
    ctas: ["Revisit a favorite home", "Line up a few more tours", "Pull comparable sales and talk offer strategy"],
    rationale: "Buyer finished touring — propose concrete next steps while interest is fresh.",
  },
  welcome: {
    run: "produceBuyerWelcome", entityType: "buyer_welcome", subject: "Welcome — let's find your home",
    purpose: "Warmly welcome the buyer now that they've signed the buyer representation agreement, and orient them to the first next steps of working together.",
    ctas: ["Confirm your search criteria", "Get your financing/pre-approval lined up", "Start touring homes that fit"],
    rationale: "Buyer-broker agreement signed — welcome the buyer and orient them to next steps.",
  },
} as const
function buyerWorld(): MemClient {
  return memSupabase({
    contacts: [{ id: C1, brokerage_id: B1, agent_id: A1, first_name: "Riley" }],
    agents: [{ id: A1, user_id: U1 }],
    users: [{ id: U1, first_name: "Dana", last_name: "Kling" }],
    agent_client_messages: [],
  })
}
async function s2() {
  section("§2 · the two buyer milestone producers run ONE engine (lib/agents/buyer-welcome-producer.ts) — copy writer + gate SIMULATED")
  check("the duplicate file is gone", gone("lib/agents/tour-followup-producer.ts"))
  check("the survivor's tombstone names it", tombstoneFor("lib/agents/tour-followup-producer.ts", "lib/agents/buyer-welcome-producer.ts"))
  const reactor = stripComments(raw("lib/kernel/event-reactor.ts"))
  check("the kernel reactor's TOUR_COMPLETED call site imports the survivor", /import\(\s*["']@\/lib\/agents\/buyer-welcome-producer["']\s*\)/.test(reactor) && /produceTourFollowUp\s*\(/.test(reactor))
  const m = await load("lib/agents/buyer-welcome-producer.ts")
  if (m.__loadError) { check("the producer loads", false, m.__loadError); return }
  for (const [key, spec] of Object.entries(MILESTONES)) {
    const db = buyerWorld(); W.svc = db; W.gen = []; W.proposals = []
    const r = await m[spec.run](B1, C1, db)
    const g = W.gen[0] ?? {}, p = W.proposals[0] ?? {}
    check(`${key}: ${spec.run} proposes ONE message`, r.proposed === 1 && W.proposals.length === 1, r)
    check(`${key}: the copy writer is asked with this milestone's purpose and calls to action, for the buyer by first name`, g.purpose === spec.purpose && JSON.stringify(g.ctas) === JSON.stringify(spec.ctas) && g.audience === "buyer" && g.recipientFirstName === "Riley" && g.agentUserId === U1, g)
    check(`${key}: the fallback copy is this milestone's, signed with the agent's name from agents.user_id → users`, (g.fallback as any)?.subject === spec.subject && /— Dana Kling$/.test((g.fallback as any)?.body ?? ""), g.fallback)
    check(`${key}: the proposal is entity_type ${spec.entityType}, Shopping Agent, portal channel, its own rationale`, p.entityType === spec.entityType && p.agentKind === "shopping_agent" && p.channel === "portal" && p.rationale === spec.rationale && p.entityId === C1 && p.recipientContactId === C1 && p.audience === "buyer", p)
    const again = await m[spec.run](B1, C1, db)
    check(`${key}: idempotent — a second run proposes nothing`, again.proposed === 0 && W.proposals.length === 1, again)
    const foreign = await m[spec.run](B2, C1, buyerWorld())
    check(`${key}: another brokerage's id proposes nothing (the contact's tenant is checked)`, foreign.proposed === 0, foreign)
  }
  // The two milestones must not answer for each other: a welcome already sent does not stop the tour follow-up.
  const db = buyerWorld(); W.svc = db; W.proposals = []
  await m.produceBuyerWelcome(B1, C1, db)
  const tour = await m.produceTourFollowUp(B1, C1, db)
  check("POSITIVE CONTROL: the idempotency key is per milestone — a sent welcome does not swallow the tour follow-up", tour.proposed === 1 && W.proposals.length === 2, tour)
  const noAgent = memSupabase({ contacts: [{ id: C1, brokerage_id: B1, agent_id: null, first_name: null }], agent_client_messages: [] })
  W.gen = []
  await m.produceTourFollowUp(B1, C1, noAgent)
  check("a buyer with no agent is signed 'Your Agent' (the deleted producer's default)", /— Your Agent$/.test((W.gen[0]?.fallback as any)?.body ?? ""), W.gen[0]?.fallback)
  check("the copy builders are unchanged and still sanitize a poisoned name", !/adults only/i.test(m.buildTourFollowUpMessage("Dana — adults only").body) && m.buildTourFollowUpMessage("Dana Kling").subject === MILESTONES.tour.subject)
}

// ═══ §3 ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════
/** The deleted stale-run-policy.ts and the video classifier, written out as the reference the merged rule is held to. */
function oracle(v: { hours: Record<string, number>; blocked: string[]; terminal: string[] }, status: string, age: number): "keep" | "escalate" {
  if (v.terminal.includes(status) || v.blocked.includes(status)) return "keep"
  const t = v.hours[status]
  return t === undefined ? "keep" : age >= t ? "escalate" : "keep"
}
async function s3() {
  section("§3 · ONE stale-run rule for the video reaper and the workflow-run reaper (lib/video/video-pipeline-reaper-policy.ts)")
  check("the duplicate file is gone", gone("lib/workflow-orchestrator/stale-run-policy.ts"))
  check("the survivor's tombstone names it", tombstoneFor("lib/workflow-orchestrator/stale-run-policy.ts", "lib/video/video-pipeline-reaper-policy.ts"))
  check("the workflow-run reaper imports the survivor", /from\s+["']@\/lib\/video\/video-pipeline-reaper-policy["']/.test(stripComments(raw("lib/workflow-orchestrator/stale-run-reaper.ts"))))
  const m = await load("lib/video/video-pipeline-reaper-policy.ts")
  if (m.__loadError) { check("the policy loads", false, m.__loadError); return }
  const WF = { hours: { running: 2, pending: 2 }, blocked: ["paused", "needs_approval"], terminal: ["completed", "done", "failed", "cancelled"] }
  const VID = { hours: { queued: 2, generating: 3 }, blocked: ["awaiting_presenter_setup"], terminal: [...m.VIDEO_FINISHED_STATUSES, "failed"] }
  check("the workflow thresholds are the deleted file's (running 2h, pending 2h)", JSON.stringify(m.WORKFLOW_RUN_STALE_HOURS) === JSON.stringify(WF.hours), m.WORKFLOW_RUN_STALE_HOURS)
  check("the video thresholds are unchanged (queued 2h, generating 3h)", JSON.stringify(m.VIDEO_STALE_HOURS) === JSON.stringify(VID.hours), m.VIDEO_STALE_HOURS)
  const statuses = [...new Set([...Object.keys(WF.hours), ...WF.blocked, ...WF.terminal, ...Object.keys(VID.hours), ...VID.blocked, ...VID.terminal, "mystery_state", ""])]
  const ages = [0, 1, 1.99, 2, 2.5, 2.99, 3, 48]
  const wfMiss: string[] = [], vidMiss: string[] = []
  for (const s of statuses) for (const a of ages) {
    if (m.classifyStaleWorkflowRun({ status: s, ageHours: a }) !== oracle(WF, s, a)) wfMiss.push(`${s}@${a}`)
    if (m.classifyStaleVideo({ status: s, ageHours: a }) !== oracle(VID, s, a)) vidMiss.push(`${s}@${a}`)
  }
  check(`classifyStaleWorkflowRun = the deleted rule on all ${statuses.length * ages.length} (status × age) cases`, wfMiss.length === 0, wfMiss)
  check(`classifyStaleVideo = its own rule on all ${statuses.length * ages.length} cases (the merge changed neither reaper)`, vidMiss.length === 0, vidMiss)
  check("POSITIVE CONTROL: the table can tell the two vocabularies apart (running escalates as a workflow, is unknown to the video reaper)",
    m.classifyStaleWorkflowRun({ status: "running", ageHours: 5 }) === "escalate" && m.classifyStaleVideo({ status: "running", ageHours: 5 }) === "keep" && m.classifyStaleVideo({ status: "generating", ageHours: 3 }) === "escalate" && m.classifyStaleWorkflowRun({ status: "generating", ageHours: 3 }) === "keep")
}

// ═══ §4 ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════
async function s4() {
  section("§4 · ONE ffmpeg meter for the podcast pass and the TV pass, on the one ffmpeg-static runner (lib/remotion/music-mixer.ts) — REAL ffmpeg")
  check("both duplicate files are gone", gone("lib/podcast/episode-audio-measure.ts") && gone("lib/video/tv-spot-measure.ts"))
  check("each caller's tombstone names its deleted meter and the survivor", tombstoneFor("lib/podcast/episode-audio-measure.ts", "lib/podcast/episode-audio.ts") && tombstoneFor("lib/video/tv-spot-measure.ts", "lib/video/tv-spot-produce.ts") && raw("lib/podcast/episode-audio.ts").includes("lib/remotion/music-mixer.ts") && raw("lib/video/tv-spot-produce.ts").includes("lib/remotion/music-mixer.ts"))
  check("both passes import the survivor", /from\s+["']@\/lib\/remotion\/music-mixer["']/.test(stripComments(raw("lib/podcast/episode-audio.ts"))) && /from\s+["']@\/lib\/remotion\/music-mixer["']/.test(stripComments(raw("lib/video/tv-spot-produce.ts"))))
  // One canonical path: the survivor already loaded ffmpeg-static (FFMPEG_BIN); the meter reads THAT loader, never a second copy.
  const LOADER = /createRequire\(import\.meta\.url\)\("ffmpeg-static"\)/g
  const mixer = stripComments(raw("lib/remotion/music-mixer.ts"))
  check("POSITIVE CONTROL: the loader finder recognises the ffmpeg-static load each deleted meter carried", ('let FFMPEG_BIN: string | null = null\ntry {\n  const ffmpegStatic = createRequire(import.meta.url)("ffmpeg-static")'.match(LOADER) ?? []).length === 1)
  check("music-mixer.ts loads ffmpeg-static exactly ONCE — the meter merged onto its FFMPEG_BIN, not beside it", (mixer.match(LOADER) ?? []).length === 1, (mixer.match(LOADER) ?? []).length)
  check("no ffmpeg-meter side file was left behind", gone("lib/remotion/ffmpeg-meter.ts"))
  const m = await load("lib/remotion/music-mixer.ts")
  if (m.__loadError) { check("the meter loads", false, m.__loadError); return }
  check("the survivor's own mixing exports are untouched (mixBackgroundMusic, masterAudioLoudness, the re-exported graph builders)", typeof m.mixBackgroundMusic === "function" && typeof m.masterAudioLoudness === "function" && typeof m.buildMusicMixFilterGraph === "function" && typeof m.buildMusicDuckFilterGraph === "function")
  const empty = [await m.measurePodcastAudio(Buffer.alloc(0)), await m.measureTvSpotFile(Buffer.alloc(0))]
  check("both measures refuse an empty file with the deleted meters' words", empty.every((r) => !r.ok && r.error === "empty file"), empty)
  if (!m.ffmpegAvailable()) { console.log("  ⏭  NOT RUN — the bundled ffmpeg binary is absent on this runtime; the real-bytes checks below need it."); return }
  const work = mkdtempSync(join(tmpdir(), "w159p-"))
  const bin = createRequire(import.meta.url)("ffmpeg-static") as string
  const ff = (args: string[]) => spawnSync(bin, ["-hide_banner", "-loglevel", "error", "-y", ...args], { encoding: "utf8" })
  try {
    const mp3 = join(work, "a.mp3"), mp4 = join(work, "v.mp4"), mute = join(work, "m.mp4")
    const a = ff(["-f", "lavfi", "-i", "sine=frequency=440:duration=2", "-ac", "2", "-ar", "44100", "-b:a", "128k", mp3])
    const v = ff(["-f", "lavfi", "-i", "testsrc=size=320x180:rate=30:duration=2", "-f", "lavfi", "-i", "sine=frequency=330:duration=2", "-shortest", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", "-ar", "48000", "-ac", "2", mp4])
    const s = ff(["-f", "lavfi", "-i", "testsrc=size=320x180:rate=30:duration=2", "-an", "-c:v", "libx264", "-pix_fmt", "yuv420p", mute])
    check("fixtures: ffmpeg made a 2 s mp3, a 2 s mp4 with sound and a silent mp4", a.status === 0 && v.status === 0 && s.status === 0, [a.stderr, v.stderr, s.stderr].join(" | ").slice(0, 300))
    const before = readdirSync(tmpdir()).filter((n) => /^(podcast|tv-spot)-measure-/.test(n)).length
    const pod = await m.measurePodcastAudio(readFileSync(mp3))
    check("podcast: the audio facts (codec, rate, channels, ~2 s) and a measured loudness and true peak", pod.ok && pod.facts.codec === "mp3" && pod.facts.sampleRate === 44100 && pod.facts.channels === 2 && Math.abs((pod.facts.durationSeconds ?? 0) - 2) < 0.2 && typeof pod.facts.integratedLufs === "number" && typeof pod.facts.truePeakDbtp === "number", pod)
    const tv = await m.measureTvSpotFile(readFileSync(mp4))
    check("TV: the container facts (320×180, 30 fps, h264, audio present) and a measured loudness", tv.ok && tv.facts.width === 320 && tv.facts.height === 180 && Math.round(tv.facts.fps ?? 0) === 30 && tv.facts.videoCodec === "h264" && tv.facts.hasAudio === true && typeof tv.facts.integratedLufs === "number", tv)
    const silent = await m.measureTvSpotFile(readFileSync(mute))
    check("TV: a silent file is measured with NO loudness (the deleted TV meter measured loudness only when the file has audio)", silent.ok && silent.facts.hasAudio === false && silent.facts.integratedLufs === null && silent.facts.truePeakDbtp === null, silent)
    const junk = await m.measurePodcastAudio(Buffer.from("not an audio file at all"))
    check("podcast: bytes with no audio stream are refused, never measured as silence", !junk.ok && /could not read an audio stream|Invalid data|ffmpeg exit/.test(junk.error), junk)
    const podOfVideo = await m.measurePodcastAudio(readFileSync(mute))
    check("POSITIVE CONTROL: the podcast meter tells a video with no audio from an audio file (no audio stream → refused)", !podOfVideo.ok, podOfVideo)
    const after = readdirSync(tmpdir()).filter((n) => /^(podcast|tv-spot)-measure-/.test(n)).length
    check("every measure removed its private temp directory", after === before, { before, after })
  } finally {
    rmSync(work, { recursive: true, force: true })
  }
}

// ═══ §5 ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════
const BARRELS = [
  { file: "lib/kernel/index.ts", spec: "@/lib/kernel", dir: "lib/kernel" },
  { file: "lib/external/index.ts", spec: "@/lib/external", dir: "lib/external" },
] as const
/** The two root-level compatibility shims that re-export the external barrel. Nothing imports them (checked below). */
const SHIMS = ["lib/zenrows-client.ts", "lib/peopledata-client.ts"]
/** Every module path in a source file's import / export-from / dynamic import() — the specifier strings, from a parse. */
function specifiersOf(file: string, src: string): string[] {
  const sf = ts.createSourceFile(file, src, ts.ScriptTarget.Latest, true, file.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS)
  const out: string[] = []
  const visit = (n: ts.Node) => {
    if ((ts.isImportDeclaration(n) || ts.isExportDeclaration(n)) && n.moduleSpecifier && ts.isStringLiteral(n.moduleSpecifier)) out.push(n.moduleSpecifier.text)
    else if (ts.isCallExpression(n) && n.expression.kind === ts.SyntaxKind.ImportKeyword && n.arguments[0] && ts.isStringLiteralLike(n.arguments[0])) out.push((n.arguments[0] as ts.StringLiteral).text)
    ts.forEachChild(n, visit)
  }
  visit(sf)
  return out
}
function barrelHit(file: string, spec: string): string | null {
  for (const b of BARRELS) {
    if (spec === b.spec || spec === `${b.spec}/index`) return b.file
    if (spec.startsWith(".") && file.startsWith(`${b.dir}/`) && file.split("/").length === b.dir.split("/").length + 1 && (spec === "." || spec === "./" || spec === "./index")) return b.file
  }
  return null
}
/** name → defining module, from the barrel's own re-export statements. */
function barrelMap(barrel: string): Map<string, string> {
  const sf = ts.createSourceFile(barrel, raw(barrel), ts.ScriptTarget.Latest, true)
  const map = new Map<string, string>()
  for (const s of sf.statements) {
    if (!ts.isExportDeclaration(s) || !s.moduleSpecifier || !ts.isStringLiteral(s.moduleSpecifier) || !s.exportClause || !ts.isNamedExports(s.exportClause)) continue
    const mod = "@/" + join(barrel, "..", s.moduleSpecifier.text).replace(/\\/g, "/")
    for (const e of s.exportClause.elements) map.set(e.name.text, `${mod}#${e.propertyName?.text ?? e.name.text}`)
  }
  return map
}
/** The files lane 159P re-pointed off a barrel (wave 159), and the barrel each one used. Two more did and were then merged away
 *  (app/actions/settings/get-global-settings.ts, app/actions/settings/update-notification-rules.ts — §6, §7). */
const REPOINTED: Record<string, "lib/kernel/index.ts" | "lib/external/index.ts"> = {
  "app/actions/ai-isa/handle-inbound-email.ts": "lib/kernel/index.ts",
  "app/actions/calendar/calendar-sync-actions.ts": "lib/kernel/index.ts",
  "app/actions/lead-lifecycle.ts": "lib/kernel/index.ts",
  "app/actions/observability/observability-actions.ts": "lib/kernel/index.ts",
  "app/actions/onboarding/agent-onboarding-actions.ts": "lib/kernel/index.ts",
  "app/actions/onboarding/onboarding-quiz-actions.ts": "lib/kernel/index.ts",
  "app/actions/onboarding/onboarding-steps-admin-actions.ts": "lib/kernel/index.ts",
  "app/actions/onboarding/training.ts": "lib/kernel/index.ts",
  "app/actions/seller-showings.ts": "lib/kernel/index.ts",
  "app/actions/settings/global-settings-actions.ts": "lib/kernel/index.ts",
  "app/actions/settings/list-notification-rules.ts": "lib/kernel/index.ts",
  "app/actions/settings/manage-notification-rules.ts": "lib/kernel/index.ts",
  "app/actions/settings/update-global-settings.ts": "lib/kernel/index.ts",
  "app/api/cron/calendar-sync/route.ts": "lib/kernel/index.ts",
  "app/api/cron/deadline-watcher/route.ts": "lib/kernel/index.ts",
  "app/api/onboarding/training/progress/route.ts": "lib/kernel/index.ts",
  "app/api/track/identify/route.ts": "lib/kernel/index.ts",
  "app/components/settings/NotificationRulesForm.tsx": "lib/kernel/index.ts",
  "app/dashboard/admin/onboarding-steps/OnboardingStepsClient.tsx": "lib/kernel/index.ts",
  "app/dashboard/admin/onboarding-steps/page.tsx": "lib/kernel/index.ts",
  "app/dashboard/isa/page.tsx": "lib/kernel/index.ts",
  "app/dashboard/onboarding/OnboardingDashboardClient.tsx": "lib/kernel/index.ts",
  "app/dashboard/settings/calendar/page.tsx": "lib/kernel/index.ts",
  "app/dashboard/superadmin/observability/page.tsx": "lib/kernel/index.ts",
  "app/notifications/page.tsx": "lib/kernel/index.ts",
  "app/settings/notifications/page.tsx": "lib/kernel/index.ts",
  "lib/ai-isa/ghost-reengagement.ts": "lib/kernel/index.ts",
  "app/actions/admin/run-scrape-test.ts": "lib/external/index.ts",
  "app/actions/lead-intelligence.ts": "lib/external/index.ts",
  "app/actions/scrape-social-media.ts": "lib/external/index.ts",
  "app/api/admin/scrape-test/route.ts": "lib/external/index.ts",
  "app/api/cron/lead-scraping/route.ts": "lib/external/index.ts",
  "lib/enrichment/contact-enrichment-core.ts": "lib/external/index.ts",
  "lib/lead-pipeline/pipeline-processor.ts": "lib/external/index.ts",
}
function walk(dir: string, out: string[] = []): string[] {
  const abs = join(ROOT, dir)
  if (!existsSync(abs)) return out
  for (const n of readdirSync(abs)) {
    if (n === "node_modules" || n.startsWith(".")) continue
    const p = join(abs, n), rel = relative(ROOT, p)
    if (statSync(p).isDirectory()) walk(rel, out)
    else if (/\.(ts|tsx|mts|js|jsx)$/.test(n) && !/\.d\.ts$/.test(n)) out.push(rel.replace(/\\/g, "/"))
  }
  return out
}
async function s5() {
  section("§5 · ONE import path: app/ and lib/ name each kernel and external function's defining module, never the barrel")
  const specimen = `import { processKernelEvent } from "@/lib/kernel"\nconst x = await import("@/lib/external")\n// import { y } from "@/lib/kernel"\nexport { z } from "./index"\n`
  const found = specifiersOf("lib/kernel/specimen.ts", stripComments(specimen)).map((s) => barrelHit("lib/kernel/specimen.ts", s)).filter(Boolean)
  check("POSITIVE CONTROL: the finder catches a static import, a dynamic import and a sibling `./index` re-export of a barrel, and not a commented one", found.length === 3 && found.filter((f) => f === "lib/kernel/index.ts").length === 2, found)
  const files = [...walk("app"), ...walk("lib")]
  const hits: string[] = []
  const shimImporters: string[] = []
  for (const f of files) {
    if (BARRELS.some((b) => b.file === f)) continue
    const src = stripComments(readFileSync(join(ROOT, f), "utf8"))
    if (!/lib\/(kernel|external)|["']\.\/?(index)?["']|zenrows-client|peopledata-client/.test(src)) continue
    for (const s of specifiersOf(f, src)) {
      const b = barrelHit(f, s)
      if (b && !SHIMS.includes(f)) hits.push(`${f} → ${s}`)
      if (s === "@/lib/zenrows-client" || s === "@/lib/peopledata-client") shimImporters.push(`${f} → ${s}`)
    }
  }
  check(`no file in app/ or lib/ imports lib/kernel/index.ts or lib/external/index.ts (${files.length} files read)`, hits.length === 0, hits)
  check("nothing in app/ or lib/ imports the two root shims that re-export the external barrel, so neither barrel is app-reachable", shimImporters.length === 0, shimImporters)
  check("both barrels are KEPT (scripts and harnesses still open them; deleting one would remove names the census tracks)", BARRELS.every((b) => existsSync(join(ROOT, b.file))))
  const maps = { "lib/kernel/index.ts": barrelMap("lib/kernel/index.ts"), "lib/external/index.ts": barrelMap("lib/external/index.ts") }
  check("the barrel maps were read (positive control for the identity check)", maps["lib/kernel/index.ts"].get("processKernelEvent") === "@/lib/kernel/notification-engine#processKernelEvent" && maps["lib/external/index.ts"].get("BatchDataClient") === "@/lib/external/batchdata-client#BatchDataClient", [maps["lib/kernel/index.ts"].get("processKernelEvent"), maps["lib/external/index.ts"].get("BatchDataClient")])
  const names = Object.entries(REPOINTED)
  check(`every file on the re-point list still exists (${names.length} files)`, names.length > 0 && names.every(([f]) => existsSync(join(ROOT, f))), names.filter(([f]) => !existsSync(join(ROOT, f))))
  const mismatched: string[] = []
  let compared = 0
  for (const [file, barrel] of names) {
    if (!existsSync(join(ROOT, file))) { mismatched.push(`${file}: missing`); continue }
    const sf = ts.createSourceFile(file, raw(file), ts.ScriptTarget.Latest, true, file.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS)
    const map = maps[barrel]
    const prefix = barrel === "lib/kernel/index.ts" ? "@/lib/kernel/" : "@/lib/external/"
    for (const s of sf.statements) {
      if (!ts.isImportDeclaration(s) || !ts.isStringLiteral(s.moduleSpecifier) || !s.moduleSpecifier.text.startsWith(prefix)) continue
      const nb = s.importClause?.namedBindings
      if (!nb || !ts.isNamedImports(nb)) continue
      for (const el of nb.elements) {
        const imported = el.propertyName?.text ?? el.name.text
        const via = map.get(imported)
        // A name the barrel never re-exported was imported from its module before this lane touched the file — not ours to judge.
        if (!via) continue
        compared++
        if (via !== `${s.moduleSpecifier.text}#${imported}`) mismatched.push(`${file}: ${imported} from ${s.moduleSpecifier.text}, the barrel handed out ${via}`)
      }
    }
  }
  check(`every re-pointed name is the SAME export the barrel handed out — same module, same name (${compared} names compared)`, mismatched.length === 0 && compared > 0, mismatched)
}

// ═══ §6 ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════
// 159I (owner OC-27): app_name is the TENANT's name — with no session there is none, so the default is empty (it was the retired
// platform name "VIP Agents AI"). Still compared word for word.
const DEFAULTS = { app_name: "", app_logo_url: null, primary_color: "#2563eb", secondary_color: "#1e40af", font_family: "Inter", fiscal_year_start: 1, timezone: "America/New_York", date_format: "MM/DD/YYYY", currency_symbol: "$", email_notifications_enabled: true, sms_notifications_enabled: false, push_notifications_enabled: false }
async function s6() {
  section("§6 · the global-settings READ has one home (app/actions/settings/global-settings-actions.ts) — seam + kernel SIMULATED")
  const F = "app/actions/settings/global-settings-actions.ts"
  check("the duplicate door is gone", gone("app/actions/settings/get-global-settings.ts"))
  check("the survivor's tombstone names it", tombstoneFor("app/actions/settings/get-global-settings.ts", F))
  const callers = ["app/settings/general/page.tsx", "app/settings/branding/page.tsx", "app/components/settings/NotificationChannelsCard.tsx"]
  check("its three callers import getGlobalSettings from the survivor", callers.every((c) => /import \{ getGlobalSettings \} from ['"]@\/app\/actions\/settings\/global-settings-actions['"]/.test(stripComments(raw(c)))), callers)
  const m = await load(F)
  if (m.__loadError) { check("the settings actions load", false, m.__loadError); return }
  const db = { tag: "acting-db" }
  W.actCtx = { ok: true, userId: U1, db, brokerageId: B1 }; W.kernelGs = []; W.gsThrow = false
  const g = await m.getGlobalSettings(), f = await m.fetchGlobalSettings()
  check("with a session, BOTH doors return the kernel's brokerage row", g?.id === "gs-1" && f?.id === "gs-1", { g, f })
  check("…and both hand the kernel the EFFECTIVE user id and the acting db (the deleted door's read-side seam)", W.kernelGs.length === 2 && W.kernelGs.every((p) => p.userId === U1 && p.db === db), W.kernelGs)
  W.actCtx = { ok: false, error: "Not signed in" }; W.kernelGs = []
  const g0 = await m.getGlobalSettings()
  let threw = ""
  try { await m.fetchGlobalSettings() } catch (e) { threw = (e as Error).message }
  check("no session: getGlobalSettings returns the deleted door's DEFAULT settings, word for word", JSON.stringify(g0) === JSON.stringify(DEFAULTS), g0)
  check("no session: fetchGlobalSettings throws the seam's own error (its contract is unchanged)", threw === "Not signed in", threw)
  check("no session: the kernel is never reached", W.kernelGs.length === 0, W.kernelGs)
  W.actCtx = { ok: true, userId: U1, db, brokerageId: B1 }; W.gsThrow = true
  const g1 = await quiet(() => m.getGlobalSettings())
  let threw2 = ""
  try { await m.fetchGlobalSettings() } catch (e) { threw2 = (e as Error).message }
  check("a failed kernel read: getGlobalSettings still renders the defaults; fetchGlobalSettings lets the failure through", JSON.stringify(g1) === JSON.stringify(DEFAULTS) && threw2 === "kernel read failed", { g1, threw2 })
  W.gsThrow = false
  check("POSITIVE CONTROL: the defaults are not what a real read returns (the cases above could tell them apart)", JSON.stringify(g) !== JSON.stringify(DEFAULTS))
}

// ═══ §7 ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════
async function s7() {
  section("§7 · the notification-rule toggle lives beside editRule (app/actions/settings/manage-notification-rules.ts) — seam, ledger, kernel SIMULATED")
  const F = "app/actions/settings/manage-notification-rules.ts"
  check("the duplicate file is gone", gone("app/actions/settings/update-notification-rules.ts"))
  check("the survivor's tombstone names it", tombstoneFor("app/actions/settings/update-notification-rules.ts", F))
  check("its one caller imports the toggle from the survivor", /updateNotificationRules as toggleRule[^\n]*from ["']@\/app\/actions\/settings\/manage-notification-rules["']/.test(stripComments(raw("app/components/settings/NotificationRulesForm.tsx"))))
  const m = await load(F)
  if (m.__loadError) { check("the rule actions load", false, m.__loadError); return }
  const RULE = "r0000159-0000-4000-8000-000000000001"
  W.writeCtx = { ok: true, userId: U1, actorUserId: "staff-1", brokerageId: B1 }; W.ledger = []; W.ruleWrites = []
  const r = await m.updateNotificationRules(RULE, { is_active: false })
  check("the toggle answers what the deleted file answered: { data: { ok: true } }", JSON.stringify(r) === JSON.stringify({ data: { ok: true } }), r)
  const l = W.ledger[0] ?? {}
  check("ONE receipt: tenant.notification_rule.toggle, LOW_RISK_WRITE, HUMAN_REQUESTED, the rule as subject, { is_active } as detail, the acting human as actor", W.ledger.length === 1 && l.action === "tenant.notification_rule.toggle" && l.riskClass === "LOW_RISK_WRITE" && l.reasonCode === "HUMAN_REQUESTED" && l.subject?.type === "notification_rule" && l.subject?.id === RULE && JSON.stringify(l.detail) === JSON.stringify({ is_active: false }) && l.actor?.userId === "staff-1" && l.brokerageId === B1, l)
  const w = W.ruleWrites[0]
  check("the kernel write gets the EFFECTIVE user id, the rule and ONLY is_active", W.ruleWrites.length === 1 && w.op === "update" && w.params.userId === U1 && w.params.ruleId === RULE && JSON.stringify(w.params.updates) === JSON.stringify({ is_active: false }), W.ruleWrites)
  W.ledger = []; W.ruleWrites = []
  await m.editRule(RULE, { rule_name: "Hot lead", is_active: true })
  check("POSITIVE CONTROL: an EDIT of the same rule still records tenant.notification_rule.update with the field names — the two receipts stay distinct", W.ledger[0]?.action === "tenant.notification_rule.update" && JSON.stringify(W.ledger[0]?.detail) === JSON.stringify({ fields: ["rule_name", "is_active"] }), W.ledger[0])
  W.writeCtx = { ok: false, error: "Read-only access: changes are not allowed" }; W.ledger = []; W.ruleWrites = []
  let refused = ""
  try { await m.updateNotificationRules(RULE, { is_active: true }) } catch (e) { refused = (e as Error).message }
  check("a read_only grant is refused before anything is written or recorded (the deleted file's seam)", refused === "Read-only access: changes are not allowed" && W.ledger.length === 0 && W.ruleWrites.length === 0, { refused, ledger: W.ledger.length, writes: W.ruleWrites.length })
}

async function main() {
  console.log(`wave159-p-guard — lane 159P merges (root ${ROOT})`)
  for (const s of [s1, s2, s3, s4, s5, s6, s7]) {
    try { await s() } catch (e) { check(`${s.name} ran to the end`, false, (e as Error).stack?.split("\n").slice(0, 4).join(" | ")) }
  }
  console.log(`\nRESULT: ${passed} passed, ${failed} failed`)
  if (failed) for (const f of fails) console.log(`  ✗ ${f}`)
  console.log(`W159P_EXIT=${failed ? 1 : 0}`)
  process.exit(failed ? 1 : 0)
}
main()
