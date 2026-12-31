#!/usr/bin/env tsx
/**
 * scripts/wave160-int-canary-guard.ts (npm run test:wave160-int-canary) — wave 160 integration: the rules that only hold when
 * the merged lanes meet. Each canary drives the product's own modules over scripts/in-memory-supabase.ts and has a failing
 * control: a copy of the module with the deciding line removed must turn the case. Evidence: SIMULATED — no provider, no
 * network, no database.
 *   C1 an image post with no logo is held by the marketing gate at BOTH publish paths
 *   C2 a team's post is judged on that team's logo; a sender on another team on theirs
 *   C3 a carousel slide with no readable logo is held before anything renders
 *   C4 a texted STOP writes sms_stop; a full opt-out then widens it, and e-mail is blocked only after that
 *   C5 the publish cron refuses a post routed to another seat's account
 */
import "./logo-fetch-stub"
import { registerHooks } from "node:module"
import { readFileSync, writeFileSync, unlinkSync, existsSync, statSync } from "node:fs"
import { pathToFileURL } from "node:url"
import { join, dirname, basename } from "node:path"
import { memSupabase, type MemClient, type Row } from "./in-memory-supabase"

const ROOT = process.cwd()
const G = globalThis as any
G.__LV = { mem: null, posted: [] as string[], slide: null }
const S = "globalThis.__LV"
const realUrl = (p: string) => pathToFileURL(join(ROOT, p)).href
const dataUrl = (c: string) => `data:text/javascript,${encodeURIComponent(c)}`

const BY_SPEC: Record<string, string> = {
  "server-only": "export {}",
  "next/cache": "export function revalidatePath(){}; export function revalidateTag(){}; export function unstable_noStore(){}; export function unstable_cache(f){ return f }",
  "next/headers": "export async function headers(){ return new Map() }; export async function cookies(){ return { get(){}, getAll(){ return [] } } }",
  "next/server": "export const NextResponse = { json: (b, i) => ({ status: (i && i.status) || 200, json: async () => b }) }",
  "@/lib/supabase/service": `export function createServiceClient(){ return ${S}.mem }`,
  "@/lib/supabase/server": `export async function createClient(){ return ${S}.mem }`,
}
// The publish cron alone gets a recording publisher and no other cron machinery.
const CRON_SPEC: Record<string, string> = {
  "@/lib/social/publisher": `export async function publishToSocialPlatform(platform){ ${S}.posted.push(platform); return { success: true, externalPostId: "x-" + platform } }`,
  "@/app/actions/cron-kernel": "export async function createCronRunContextAction(){ return { success: true, data: { context_id: 'sim' } } } export async function recordCronStartAction(){ return { success: true } } export async function recordCronSuccessAction(){ return { success: true } } export async function recordCronFailureAction(){ return { success: true } }",
  "@/lib/cron-auth": "export const verifyCronAuth = () => null",
  "@/lib/kernel/brand-compliance": "export async function checkBrandCompliance(){ return { passed: true, violations: [] } }",
  "@/lib/social/assemble-disclosures": "export async function assembleSocialDisclosures(){ return { lines: [] } } export function appendDisclosures(c){ return c }",
  "@/lib/video/youtube-publish": "export async function sweepYouTubeBackfill(){ return { queued: 0, tenants: 0, notes: [] } } export async function resolveYouTubePrivacy(){ return { ok: true, privacyStatus: 'private' } } export async function recordYouTubePublishOnAsset(){ return { ok: true } }",
  "@/lib/agents/asset-manager-actions": "export async function runApprovedTopicMediaJobs(){ return { commissioned: 0, alreadyStaged: 0, held: [], errors: [] } }",
  "@/lib/marketing/humanize-final": "export async function recordDoorPublication(){ return { ok: true } }",
  "@/lib/kernel/emit": "export async function emitKernelEvent(){ return { lifecycleEventId: 'e', error: null } } export function asWriteResult(){ return { data: { id: 'e' }, error: null } }",
}
const SLIDE = `${S}.slide`
const RENDER_SPEC: Record<string, string> = {
  "@/lib/cron-auth": "export const verifyCronAuth = () => null",
  "@/lib/billing/plan-tier": "export const resolvePlanTier = async () => 'brokerage'",
  "@/lib/remotion/bundle-cache": "export const getBundle = async () => 'bundle'",
  "@/lib/remotion/chromium-executable": "export const resolveChromiumExecutable = async () => undefined",
  "@/lib/remotion/registry": `export const claimQueuedRender = async () => ({ data: ${SLIDE}.row, error: null }); export const getComposition = async () => ({ is_active: true, duration_frames: 1 }); export const canAccessComposition = () => true; export const recordRenderCompleted = async (i) => { ${SLIDE}.done.push(i) }`,
  "@/lib/remotion/render-coordinator": "export const finalizeCoordinatedRender = async () => ({})",
  "@/lib/remotion/composition-cache": "export const NO_FINISH = {}",
  "@/lib/remotion/render-cache": "export const predictFinishInputs = async () => ({}); export const probeRenderCache = async () => ({ hit: null, cacheable: false }); export const serveFromCache = async () => ({ ok: false }); export const stampRenderKeys = async () => {}",
  "@/lib/remotion/content-contract": "export const missingContentProps = () => []; export const describeMissingContent = () => ''; export const contentContractError = () => ''; export const finishVoiceoverUrl = () => null",
  "@/lib/video/reel-voiceover": "export const stagedVoiceoverRefusal = async () => null; export const stagedLikenessRefusal = async () => null",
  "@/lib/storage/signed-doc-url": "export const resolveDocumentRefsInProps = async (_s, p) => ({ ok: true, props: p })",
  "@/lib/remotion/media-host": `export const RENDER_MEDIA_BUCKET = 'video-assets'; export const renderHostBucketFor = () => 'video-assets'; export const hostRenderedMedia = async (_s, p) => { ${SLIDE}.hosted.push(p); return 'https://x.test/' + p }`,
  "@/lib/marketing/capture-render-asset": "export const captureRenderAsMarketingAsset = async () => {}",
  "@remotion/renderer": `import fs from 'node:fs/promises'; export const selectComposition = async () => ({ duration_frames: 1 }); export const renderMedia = async () => ({}); export const renderStill = async (o) => { if (${SLIDE}.renderFails) throw new Error("Your logo file can't be read. Re-upload your logo so we can verify it."); ${SLIDE}.rendered++; await fs.writeFile(o.output, 'png') }`,
}
function aliasPath(rel: string): string | null {
  for (const c of [rel, `${rel}.ts`, `${rel}.tsx`, `${rel}/index.ts`, `${rel}/index.tsx`]) { const p = join(ROOT, c); if (existsSync(p) && !statSync(p).isDirectory()) return p }
  return null
}
registerHooks({
  resolve(spec: string, ctx: any, next: any) {
    const from = String(ctx?.parentURL ?? "")
    if (RENDER_SPEC[spec] !== undefined && from.includes("/render-composition/")) return { url: dataUrl(RENDER_SPEC[spec]), shortCircuit: true }
    if (CRON_SPEC[spec] !== undefined && from.includes("/publish-social-posts/")) return { url: dataUrl(CRON_SPEC[spec]), shortCircuit: true }
    if (BY_SPEC[spec] !== undefined) return { url: dataUrl(BY_SPEC[spec]), shortCircuit: true }
    if (spec.startsWith("@/")) { const p = aliasPath(spec.slice(2)); if (p) return next(pathToFileURL(p).href, ctx) }
    return next(spec, ctx)
  },
})

let passed = 0, failed = 0
function check(name: string, ok: unknown, detail?: unknown) {
  if (ok) { passed++; console.log(`  ok   ${name}`) } else { failed++; console.log(`  FAIL ${name}${detail === undefined ? "" : ` — ${String(JSON.stringify(detail)).slice(0, 400)}`}`) }
}
const section = (s: string) => console.log(`\n── ${s}`)
const load = (p: string): Promise<any> => import(realUrl(p))
/** A copy of one module with `from` replaced, beside the original so its imports resolve. */
let mutN = 0
async function mutated(path: string, from: string, to: string): Promise<any> {
  const src = readFileSync(join(ROOT, path), "utf8")
  if (!src.includes(from)) throw new Error(`mutation anchor not found in ${path}: ${from}`)
  const file = join(ROOT, dirname(path), `${basename(path, ".ts")}.__int${++mutN}.ts`)
  writeFileSync(file, src.replace(from, () => to))
  try { return await import(pathToFileURL(file).href) } finally { unlinkSync(file) }
}

const B = "b1000000-0000-4000-8000-000000000001", P = "a1000000-0000-4000-8000-000000000001"
const ME = "u-me", PEER = "u-peer", TA = "team-a", TB = "team-b"
const CDN = "https://cdn.example.test"
const PIC = `${CDN}/front.jpg`
const acct = (id: string, user: string): Row => ({ id, brokerage_id: B, user_id: user, platform: "facebook", account_id: `page-${id}`, access_token: "tok", is_active: true })
const post = (extra: Row = {}): Row => ({ id: P, brokerage_id: B, user_id: ME, platform: "facebook", social_account_id: "acct-me", content: "Just listed, offered by Harbor Realty", media_urls: [PIC], hashtags: [], status: "scheduled", approval_status: "approved", scheduled_for: "2020-01-01T00:00:00Z", error_count: 0, post_brief: null, ...extra })
/** logo URLs: undefined = none on file; a path containing "broken" reads as something that is not an image. */
const world = (o: { brokerage?: string; teamA?: string; teamB?: string; post?: Row } = {}): MemClient => (G.__LV.mem = memSupabase({
  brokerages: [{ id: B, name: "Harbor Realty", plan_tier: "brokerage", status: "active", logo_url: o.brokerage ?? null }],
  teams: [{ id: TA, brokerage_id: B, team_lead_id: null, name: "A", logo_url: o.teamA ?? null }, { id: TB, brokerage_id: B, team_lead_id: null, name: "B", logo_url: o.teamB ?? null }],
  users: [{ id: ME, brokerage_id: B, user_type: "agent", status: "active", deleted_at: null }, { id: PEER, brokerage_id: B, user_type: "agent", status: "active", deleted_at: null }],
  agents: [{ id: "ag-me", user_id: ME, brokerage_id: B, team_id: o.teamA === undefined ? null : TA }, { id: "ag-peer", user_id: PEER, brokerage_id: B, team_id: o.teamB === undefined ? null : TB }],
  social_media_accounts: [acct("acct-me", ME), acct("acct-peer", PEER)],
  social_posts: [o.post ?? post()], social_publish_log: [], social_engagement_tracking: [], agent_action_ledger: [], notifications: [], marketing_assets: [], ai_video_projects: [], listing_media: [], orchestrator_tasks: [],
}, { uuidIds: true, stampCreatedAt: true, unique: { agent_action_ledger: [["idempotency_key"]] } }))
const row = (w: MemClient) => w.tables.social_posts[0] as Record<string, any>

const CRON = "app/api/cron/publish-social-posts/route.ts"
async function tick(route: any, w: MemClient) {
  G.__LV.mem = w; G.__LV.posted = []
  await route.GET(new Request("https://app.example.test/api/cron/publish-social-posts"))
  return { posted: G.__LV.posted.length as number, status: row(w).status as string, why: String(row(w).error_message ?? "") }
}
const SERVICE = "lib/services/social-publishing.service.ts"
async function schedule(svc: any, w: MemClient) {
  G.__LV.mem = w
  const r = await svc.schedulePost({ postId: P, scheduledFor: "2030-01-01T00:00:00Z" })
  return { ok: r.success as boolean, status: row(w).status as string, why: String(r.error ?? "") }
}

async function main() {
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://ref.supabase.example.test"
  const cron = await load(CRON), service = await load(SERVICE)

  section("C1 · an image post with no logo is held at both publish paths")
  const draft = () => post({ status: "draft" })
  let s = await schedule(service, world({ post: draft() }))
  check("schedule: held with 'Add your logo', still a draft", !s.ok && s.status === "draft" && /Add your logo/.test(s.why), s)
  s = await schedule(service, world({ brokerage: `${CDN}/ok-1.png`, post: draft() }))
  check("[control] schedule: with a readable logo it is scheduled", s.ok && s.status === "scheduled", s)
  let t = await tick(cron, world())
  check("cron: nothing sent, held with 'Add your logo'", t.posted === 0 && t.status === "scheduled" && /Add your logo/.test(t.why), t)
  t = await tick(cron, world({ brokerage: `${CDN}/ok-2.png` }))
  check("[control] cron: with a readable logo it publishes", t.posted === 1 && t.status === "published", t)
  t = await tick(await mutated(CRON, "if (why !== null) {", "if (false) {"), world())
  check("[failing control] with the cron's hold removed the logo-less post goes out", t.posted === 1, t)
  s = await schedule(await mutated(SERVICE, "if (!gate.passed) return", "if (false) return"), world({ post: draft() }))
  check("[failing control] with the service's hold removed the logo-less post is scheduled", s.ok, s)

  section("C2 · each team's own logo")
  const { resolveBrandContext } = await load("lib/branding/resolve-brand-context.ts")
  const logos = { brokerage: `${CDN}/brk.png`, teamA: `${CDN}/team-a.png`, teamB: `${CDN}/team-b.png` }
  world(logos)
  const seen = await Promise.all([ME, PEER].map(async (u) => (await resolveBrandContext({ brokerageId: B, teamId: null, agentUserId: u })).visual.logoUrl))
  check("team A's sender gets team A's logo, team B's sender team B's", seen[0] === logos.teamA && seen[1] === logos.teamB, seen)
  const split = { brokerage: `${CDN}/brk2.png`, teamA: `${CDN}/team-a2.png`, teamB: `${CDN}/broken-team-b.png` }
  const mine = await tick(cron, world(split))
  const theirs = await tick(cron, world({ ...split, post: post({ user_id: PEER, social_account_id: "acct-peer" }) }))
  check("cron: team A's post is judged on A's logo and goes out", mine.posted === 1, mine)
  check("[failing control] team B's post is judged on B's unreadable logo and is held, though A's and the brokerage's read", theirs.posted === 0 && /can't be read/.test(theirs.why), theirs)

  section("C3 · a carousel slide with no readable logo is held before render")
  const RENDER = "app/api/internal/remotion/render-composition/route.ts"
  const logoFile = (n: string) => `https://ref.supabase.example.test/storage/v1/object/public/brokerage-assets/${B}/${n}.png`
  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhWmP0gAAAABJRU5ErkJggg==", "base64")
  const bucket = { from: () => ({ download: async (path: string) => path.includes("good") ? { data: new Blob([png]), error: null } : { data: null, error: { message: "Object not found" } } }) }
  const render = async (route: any, logoUrl: string | null) => {
    G.__LV.slide = { row: { id: `r-${++mutN}`, brokerage_id: B, composition_id: "CarouselSlide", input_props: { brand: { logoUrl }, title: "t", body: "b", kicker: "k" }, entity_type: "social_carousel", entity_id: "l1" }, done: [], hosted: [], rendered: 0, renderFails: false }
    world(); (G.__LV.mem as any).storage = bucket
    await (await route.POST({ headers: new Headers(), json: async () => ({ render_id: G.__LV.slide.row.id }) } as any)).json()
    return { rendered: G.__LV.slide.rendered as number, why: String(G.__LV.slide.done.at(-1)?.errorMessage ?? "") }
  }
  const renderRoute = await load(RENDER)
  let r = await render(renderRoute, null)
  check("no logo on file: nothing rendered, 'Add your logo'", r.rendered === 0 && /Add your logo/.test(r.why), r)
  r = await render(renderRoute, logoFile("gone"))
  check("a logo that cannot be read: nothing rendered", r.rendered === 0 && /can't be read/.test(r.why), r)
  r = await render(renderRoute, logoFile("good"))
  check("[control] a readable logo renders", r.rendered === 1, r)
  r = await render(await mutated(RENDER, "if (why) {", "if (false) {"), logoFile("gone"))
  check("[failing control] with the hold removed the slide renders without a readable logo", r.rendered === 1, r)

  section("C4 · texted STOP is sms_stop, then a full opt-out widens it")
  process.env.TWILIO_PHONE_NUMBER = "+15550009999"
  const FROM = "+15551230000"
  const SL = "lib/platform/suppression-list.ts"
  const sms = await load("lib/voice/sms-inbound.ts"), check_ = await load("lib/kernel/compliance/check-suppression.ts")
  const run = async (list: any) => {
    const w = (G.__LV.mem = memSupabase({ platform_suppression_list: [], contact_suppression_list: [] }, { uuidIds: true, unique: { platform_suppression_list: [["phone_digits"], ["email"]] } }))
    const blocked = async (channel: string) => (await check_.checkSuppression({ phone: FROM, brokerageId: B, channel })).suppressed as boolean
    await sms.recordPlatformStop("+15550009999", FROM, "STOP")
    const before = { reason: (w.tables.platform_suppression_list[0] as any)?.reason as string, sms: await blocked("sms"), email: await blocked("email") }
    await list.addToSuppressionList({ phone: FROM, reason: "explicit_opt_out" })
    const after = { reason: (w.tables.platform_suppression_list[0] as any)?.reason as string, rows: w.tables.platform_suppression_list.length, email: await blocked("email") }
    return { before, after }
  }
  const c4 = await run(await load(SL))
  check("the STOP writes sms_stop: texts blocked, e-mail not", c4.before.reason === "sms_stop" && c4.before.sms && !c4.before.email, c4)
  check("the full opt-out widens that row to explicit_opt_out and only then blocks e-mail", c4.after.reason === "explicit_opt_out" && c4.after.rows === 1 && c4.after.email, c4)
  const stuck = await run(await mutated(SL, "if (found.some((r) => covers(r.reason, reason))) return null", "return null; if (found.some((r) => covers(r.reason, reason))) return null"))
  check("[failing control] with widening removed the row stays sms_stop and e-mail is not blocked", stuck.after.reason === "sms_stop" && !stuck.after.email, stuck)

  section("C5 · another seat's account is refused on the cron path")
  const logo = { brokerage: `${CDN}/ok-5.png` }
  const borrowed = () => post({ social_account_id: "acct-peer" })
  t = await tick(cron, world({ ...logo, post: borrowed() }))
  check("a post routed to a colleague's account is not sent, and says whose it is", t.posted === 0 && t.status === "failed" && /belongs to someone other than the post's author/.test(t.why), t)
  t = await tick(cron, world(logo))
  check("[control] the author's own account publishes", t.posted === 1, t)
  t = await tick(await mutated(CRON, "if (!may.ok) throw new Error(", "if (false) throw new Error("), world({ ...logo, post: borrowed() }))
  check("[failing control] with the verdict ignored the borrowed account is used", t.posted === 1, t)

  section("one logo reader")
  // A logo's BYTES come from lib/branding/logo-readable.ts logoStorage only: never a URL fetched by a consumer.
  const { execSync } = await import("node:child_process")
  const { blankComments } = await import("./strip-comments")
  const FETCHED = /(?:\bfetch|\bapprovedImageBytes)\s*\([^)\n]*logo|\bcallConnector\b[^;]{0,200}?\burl:\s*[\w.]*logoUrl\b/i
  const product = execSync("git ls-files app lib", { cwd: ROOT, encoding: "utf8" }).split("\n").filter((f) => /\.tsx?$/.test(f) && existsSync(join(ROOT, f)))
  const fetchers = product.filter((f) => FETCHED.test(blankComments(readFileSync(join(ROOT, f), "utf8"))))
  check(`no product file fetches a logo URL (${product.length} files read)`, fetchers.length === 0, fetchers)
  check("[control] the finder names all three shapes it replaced", ['callConnector<Buffer>({\n connector: "asset-download", baseUrl: "", path: "", url: opts.brand.logoUrl,', 'await approvedImageBytes(media?.logoUrl ?? null)', 'await fetch(logoUrl)'].every((x) => FETCHED.test(x)))

  section("an approval covers the exact consent wording")
  const legal = await load("lib/legal/subscription-agreement.ts")
  const consent = await load("lib/kernel/compliance/require-contact-consent.ts")
  const db = memSupabase({ platform_contract_templates: [] })
  const waiting = consent.consentWordingsForApproval()
  const voiced = waiting.find((w: any) => /\n/.test(w.text) && w.key === "ai_voice_call_disclosure") ?? waiting[0]
  const other = waiting.find((w: any) => w.key !== voiced.key)
  const state = async (k: string) => (await consent.resolveConsentWordingActivation(db, k)).state
  check(`[control] held before any approval (${waiting.length} wordings wait)`, waiting.length > 1 && (await state(voiced.key)) === "held")
  const stale = await consent.approveConsentWording(db, { key: voiced.key, seenSha256: "0".repeat(64), actorUserId: ME, note: "Owner, SIMULATED" })
  check("a text that changed since it was read is not approved", stale.ok === false && (await state(voiced.key)) === "held", stale)
  const ok1 = await consent.approveConsentWording(db, { key: voiced.key, seenSha256: voiced.sha256, actorUserId: ME, note: "Owner, SIMULATED" })
  const ok2 = await consent.approveConsentWording(db, { key: other.key, seenSha256: other.sha256, actorUserId: ME, note: "Owner, SIMULATED" })
  check("the recorded approval activates that wording", ok1.ok && ok2.ok && (await state(voiced.key)) === "active" && (await state(other.key)) === "active", { ok1, ok2, a: await state(voiced.key) })
  const activated = await legal.activateSubscriptionTemplate(db, { templateId: (ok1 as any).id, actorUserId: ME })
  check("making one wording active retires no other wording", (await state(other.key)) === "active", activated)

  section("one raise for a refused stop, spoken or written")
  const writer = await load("lib/ai-isa/opt-out-writer.ts")
  const raised = memSupabase({ self_heal_events: [], notifications: [] })
  await writer.raiseSpokenOptOutNotRecorded(raised, { brokerageId: B, entityType: "contact", entityId: "c1", callId: null, error: "refused", message: { words: "STOP", channel: "sms", reviewerIds: [ME, PEER] } })
  const bells = (raised as any).tables.notifications as Row[], exceptions = (raised as any).tables.self_heal_events as Row[]
  check("a written stop that was refused is one exception and one bell per reviewer", exceptions.length === 1 && bells.length === 2 && bells.every((n) => n.title === "An opt-out was NOT recorded"), { exceptions: exceptions.length, bells: bells.length })

  console.log(`\nwave160-int-canary: ${passed} passed, ${failed} failed · evidence SIMULATED (in-memory database, no provider)`)
  process.exit(failed ? 1 : 0)
}
void main()
