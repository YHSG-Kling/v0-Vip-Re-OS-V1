#!/usr/bin/env tsx
/**
 * scripts/wave160-pub-guard.ts — wave 160, lane PUB: social publishing tells the truth. A post goes out as the user made it or is
 * refused with the reason; success is never reported for a post the provider changed, dropped or did not confirm.
 *
 * Run:          npx tsx scripts/wave160-pub-guard.ts
 * Red at base:  W160PUB_ROOT=<a 7bdd21065 tree> npx tsx scripts/wave160-pub-guard.ts
 *
 * Evidence: SIMULATED. The connector gateway and the Meta client are scripted fakes (no network); the database is
 * scripts/in-memory-supabase.ts. BLIND SPOTS: no provider was called, so request shapes rest on the provider docs cited beside
 * each call in lib/social/publisher.ts; real upload sizes, processing times and error bodies are unproven. §9's cron, manual-action
 * and preset checks read stripped source; the Transistor claim is driven.
 */
import { readFileSync } from "node:fs"
import "./logo-fetch-stub" // FIXTURE MOVED (OI-W160-13): the fixture logo stands for a readable image object in our bucket (nothing fetched)
import { registerHooks } from "node:module"
import { existsSync, statSync } from "node:fs"
import { pathToFileURL } from "node:url"
import { join } from "node:path"
import { memSupabase, type MemClient } from "./in-memory-supabase"

const ROOT = process.env.W160PUB_ROOT || process.cwd()
let passed = 0, failed = 0
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; console.log(`  ✓ ${name}`) }
  else { failed++; console.log(`  ✗ ${name}${detail === undefined ? "" : ` — ${String(JSON.stringify(detail)).slice(0, 300)}`}`) }
}
const section = (s: string) => console.log(`\n═══ ${s} ═══`)

// ── seams ───────────────────────────────────────────────────────────────────
type Call = { connector: string; path: string; method: string; body: any; headers: any; url?: string }
type Reply = { ok: boolean; status?: number; data?: any; error?: string | null; headers?: Record<string, string> }
const G = globalThis as any
G.__PUB = { calls: [] as Call[], route: (() => undefined) as (c: Call) => Reply | undefined, db: null as MemClient | null }
const S = "globalThis.__PUB"
const dataUrl = (c: string) => `data:text/javascript,${encodeURIComponent(c)}`
const record = (connector: string, path: string, method: string, body: string) =>
  `const c = { connector: ${connector}, path: ${path}, method: ${method}, body: ${body}, headers: a && a.headers, url: a && a.url }; ${S}.calls.push(c)`
const STUBS: Record<string, string> = {
  "server-only": "export {}",
  "@/lib/agentic-os/connector-gateway": `export async function callConnector(a){ ${record("a.connector", "a.path || ''", "a.method || 'POST'", "a.body")}; const r = ${S}.route(c) || { ok: false, error: 'unscripted call ' + c.method + ' ' + (c.url || c.path) }; return { ok: r.ok, status: r.status ?? (r.ok ? 200 : 400), data: r.data ?? null, headers: r.headers || {}, error: r.error ?? null } }`,
  "@/lib/providers/meta/client": `async function graph(method, p, body){ const a = null; ${record("'meta'", "p.join('/')", "method", "body")}; const r = ${S}.route(c) || { ok: false, error: 'unscripted graph ' + c.path }; return { ok: r.ok, data: r.data ?? null, error: r.error ?? null } }
    export const graphPost = (t, p, body) => graph('POST', p, body); export const graphGet = (t, p, q) => graph('GET', p, q)`,
  "@/lib/supabase/service": `export function createServiceClient(){ return ${S}.db }`,
  "next/server": "export const NextResponse = { json: (b, i) => ({ status: (i && i.status) || 200, json: async () => b }) }",
  "@/app/actions/cron-kernel": "export async function createCronRunContextAction(){ return { success: true, data: { context_id: 'sim' } } } export async function recordCronStartAction(){ return { success: true } } export async function recordCronSuccessAction(){ return { success: true } } export async function recordCronFailureAction(){ return { success: true } }",
  "@/lib/cron-auth": "export const verifyCronAuth = () => null",
  "@/lib/kernel/brand-compliance": "export async function checkBrandCompliance(){ return { passed: true, violations: [] } }",
  "@/lib/social/assemble-disclosures": "export async function assembleSocialDisclosures(){ globalThis.__PUB.onDisclose && globalThis.__PUB.onDisclose(); return { lines: [] } } export function appendDisclosures(c){ return c }",
  "@/lib/security/secret-crypto": "export function decryptSecret(v){ return v } export function decryptSecretFields(o){ return o } export function encryptSecret(v){ return v }",
  "@/lib/video/youtube-publish": "export async function sweepYouTubeBackfill(){ return { queued: 0, tenants: 0, notes: [] } } export async function resolveYouTubePrivacy(){ return { ok: true, privacyStatus: 'private', detail: '' } } export async function recordYouTubePublishOnAsset(){ return { ok: true } }",
  "@/lib/agents/asset-manager-actions": "export async function runApprovedTopicMediaJobs(){ return { commissioned: 0, alreadyStaged: 0, held: [], errors: [] } }",
  "@/lib/marketing/humanize-final": "export async function recordDoorPublication(){ return { ok: true } }",
  "@/lib/kernel/emit": "export async function emitKernelEvent(){ return { lifecycleEventId: 'e', error: null } } export function asWriteResult(){ return { data: { id: 'e' }, error: null } }",
  "next/headers": "export async function headers(){ return new Map() }",
  "next/cache": "export function revalidatePath(){}",
  "@/lib/auth/platform-guard": "export async function requirePlatformCapability(){ return { ok: true, userId: 'staff-1' } }",
  "@/lib/platform/platform-social": "export const CHANNEL_LABELS = { facebook: 'Facebook' }; export const isPlatformSocialChannel = (c) => c === 'facebook'; export const channelDispatchSupport = () => ({ supported: true, publisherPlatform: 'facebook' }); export async function getChannelPublishCredential(){ return { ok: true, accessToken: 'tok', accountId: 'page' } } export async function fetchMetaPostPermalink(){ return 'https://facebook.example.test/p/1' } export async function fetchChannelProfile(){ return { ok: false } } export async function getPlatformSocialAccounts(){ return [] } export async function startPlatformSocialConnect(){} export async function disconnectPlatformChannel(){} export async function verifyPlatformChannel(){} export async function completePlatformFacebookPageSelection(){}",
  "@/lib/kernel/notification-engine": "export async function processKernelEvent(){}",
  "@/lib/kernel/write-sentinel": "export async function sentinelWrite(_s, p){ return await p } export async function recordBestEffortLoss(){}",
}
function alias(rel: string): string | null {
  for (const c of [rel, `${rel}.ts`, `${rel}.tsx`, `${rel}/index.ts`]) { const p = join(ROOT, c); if (existsSync(p) && !statSync(p).isDirectory()) return p }
  return null
}
registerHooks({
  resolve(spec: string, ctx: any, next: any) {
    if (STUBS[spec] !== undefined) return { url: dataUrl(STUBS[spec]), shortCircuit: true }
    const a = spec.startsWith("@/") ? alias(spec.slice(2)) : null
    return next(a ? pathToFileURL(a).href : spec, ctx)
  },
})
const load = (p: string): Promise<any> => import(pathToFileURL(join(ROOT, p)).href)

const CDN = "https://cdn.example.test"
const FILE: Record<string, string> = { jpg: "image/jpeg", png: "image/png", mp4: "video/mp4", gif: "image/gif" }
/** Every provider answering happily; a case overrides one step. */
function happy(c: Call): Reply {
  const where = `${c.url ?? ""} ${c.path}`
  if (c.connector === "asset-download") return { ok: true, data: Buffer.from("bytes"), headers: { "content-type": FILE[String(c.url).split(".").pop()!] ?? "" } }
  if (c.connector === "meta") {
    if (c.path.endsWith("content_publishing_limit")) return { ok: true, data: { data: [{ quota_usage: 0, config: { quota_total: 50 } }] } }
    if (c.method === "GET") return { ok: true, data: { status_code: "FINISHED", status: { video_status: "ready" } } }
    return { ok: true, data: { id: `m${G.__PUB.calls.length}` } }
  }
  if (c.connector === "twitter") {
    if (where.includes("2/tweets")) return { ok: true, data: { data: { id: "tweet-1" } } }
    return { ok: true, data: { data: { id: "900", processing_info: undefined } } }
  }
  if (c.connector === "linkedin") {
    if (where.includes("registerUpload")) return { ok: true, data: { value: { asset: "urn:li:digitalmediaAsset:A1", uploadMechanism: { "com.linkedin.digitalmedia.uploading.MediaUploadHttpRequest": { uploadUrl: "https://upload.li.test/1" } } } } }
    if (where.includes("initializeUpload")) return { ok: true, data: { value: { uploadUrl: "https://upload.li.test/i", image: `urn:li:image:I${G.__PUB.calls.length}` } } }
    if (where.includes("v2/assets/")) return { ok: true, data: { recipes: [{ status: "AVAILABLE" }] } }
    if (where.includes("rest/posts")) return { ok: true, data: {}, headers: { "x-restli-id": "urn:li:share:2" } }
    if (where.includes("ugcPosts")) return { ok: true, data: { id: "urn:li:share:1" } }
    return { ok: true, data: {} }
  }
  if (c.connector === "tiktok") {
    if (where.includes("creator_info")) return { ok: true, data: { data: { privacy_level_options: ["PUBLIC_TO_EVERYONE"] }, error: { code: "ok" } } }
    if (where.includes("status/fetch")) return { ok: true, data: { data: { status: "PUBLISH_COMPLETE", publicaly_available_post_id: [777] }, error: { code: "ok" } } }
    return { ok: true, data: { data: { publish_id: "pub-1" }, error: { code: "ok" } } }
  }
  if (c.connector === "google_business") return { ok: true, data: { name: "accounts/1/locations/2/localPosts/3", state: "LIVE" } }
  if (c.connector === "pinterest") return { ok: true, data: { id: "pin-1" } }
  if (c.connector === "youtube") return c.method === "PUT" ? { ok: true, data: { id: "yt-1", status: { privacyStatus: "public", uploadStatus: "uploaded" } } } : { ok: true, data: {}, headers: { location: "https://upload.yt.test/1" } }
  return { ok: false, error: "unknown connector" }
}

// FIXTURE MOVED (wave 160 r3): Instagram's first request is now the daily-limit read, so a container is the first POST and a
// processing poll is any other GET.
const isPoll = (c: Call) => c.method === "GET" && !c.path.endsWith("content_publishing_limit")
const made = (x: { calls: Call[] }) => x.calls.find((c) => c.method === "POST")?.body
async function main() {
  console.log(`wave160-pub-guard — tree: ${ROOT}`)
  G.__PUB.db = memSupabase({ api_response_logs: [], marketing_assets: [], ai_video_projects: [] }, { uuidIds: true })
  const pub = await load("lib/social/publisher.ts")
  const run = async (platform: string, p: Record<string, unknown> = {}, over?: (c: Call) => Reply | undefined) => {
    G.__PUB.calls = []; G.__PUB.route = (c: Call) => over?.(c) ?? happy(c)
    const r = await pub.publishToSocialPlatform(platform, { content: "Just listed: 12 Harbor Lane", accessToken: "tok", accountId: "acct", poll: { intervalMs: 0, attempts: 3 }, ...p })
    const calls = G.__PUB.calls as Call[]
    return { r, calls, to: (frag: string) => calls.filter((c) => `${c.url ?? ""} ${c.path}`.includes(frag)) }
  }
  const at = (frag: string, reply: Reply) => (c: Call) => (`${c.url ?? ""} ${c.path}`.includes(frag) ? reply : undefined)
  const no = { ok: false, error: "HTTP 403 forbidden" }
  const img = (n: number) => Array.from({ length: n }, (_, i) => `${CDN}/${i + 1}.jpg`)
  const mp4 = [`${CDN}/tour.mp4`]

  section("1  X: media is uploaded and attached, or nothing is posted")
  let x = await run("twitter", { mediaUrls: img(2) })
  check("two photos: uploaded, then one tweet carrying both media ids", x.r.success === true && x.to("2/media/upload").length === 2 && x.to("2/tweets")[0]?.body?.media?.media_ids?.length === 2, x.r)
  x = await run("twitter", { mediaUrls: mp4 })
  check("video: initialize, append, finalize, then the tweet", x.r.success === true && x.to("initialize").length === 1 && x.to("/append").length === 1 && x.to("finalize").length === 1 && x.to("2/tweets").length === 1, x.r)
  x = await run("twitter", { mediaUrls: img(1) }, at("2/media/upload", no))
  check("ADVERSE: the upload is refused — not a success and no text-only tweet", x.r.success === false && x.to("2/tweets").length === 0 && /Nothing was posted/.test(x.r.error), x.r)
  x = await run("twitter", { content: "a".repeat(270), hashtags: ["justlisted", "realestate"] })
  check("hashtags push past 280: refused, never cut to fit", x.r.success === false && x.calls.length === 0 && /limit of 280/.test(x.r.error), x.r)
  x = await run("twitter")
  check("[control] a text post still publishes once", x.r.success === true && x.calls.length === 1 && x.calls[0].body.text === "Just listed: 12 Harbor Lane", x.r)

  section("2  Instagram: a video goes through the reel container, is polled, then published")
  let ig = await run("instagram", { mediaUrls: mp4 })
  check("video: REELS container with video_url, status read, then media_publish", ig.r.success === true && made(ig)?.media_type === "REELS" && made(ig)?.video_url === mp4[0] && !made(ig)?.image_url && ig.calls.some(isPoll) && ig.to("media_publish").length === 1, ig.calls)
  ig = await run("instagram", { mediaUrls: mp4 }, (c) => (isPoll(c) ? { ok: true, data: { status_code: "ERROR" } } : undefined))
  check("ADVERSE: processing ERROR — refused, never published", ig.r.success === false && ig.to("media_publish").length === 0 && /Nothing was posted/.test(ig.r.error), ig.r)
  ig = await run("instagram", { mediaUrls: mp4 }, (c) => (isPoll(c) ? { ok: true, data: { status_code: "IN_PROGRESS" } } : undefined))
  check("ADVERSE: still processing at the deadline — refused, not published, not 'unknown'", ig.r.success === false && !ig.r.outcomeUnknown && ig.to("media_publish").length === 0 && !/timed out/i.test(ig.r.error), ig.r)
  ig = await run("instagram", { mediaUrls: img(1) })
  check("[control] one photo: image container then publish", ig.r.success === true && made(ig)?.image_url === img(1)[0] && ig.calls.filter((c) => c.method === "POST").length === 2, ig.calls)

  section("3  Facebook: video to /videos, several photos as ONE post")
  let fb = await run("facebook", { mediaUrls: mp4 })
  check("video goes to acct/videos (not /photos)", fb.r.success === true && fb.to("acct/videos").length === 1 && fb.to("acct/photos").length === 0 && fb.calls[0].body.file_url === mp4[0], fb.calls)
  fb = await run("facebook", { mediaUrls: mp4 }, (c) => (c.method === "GET" ? { ok: true, data: { status: { video_status: "error" } } } : undefined))
  check("ADVERSE: Facebook cannot process the video — not a success", fb.r.success === false, fb.r)
  fb = await run("facebook", { mediaUrls: img(3) })
  check("3 photos: 3 unpublished uploads then one /feed post with all three", fb.r.success === true && fb.to("acct/photos").length === 3 && fb.to("acct/photos").every((c) => c.body.published === false) && fb.to("acct/feed")[0]?.body?.attached_media?.length === 3, fb.calls)
  let n = 0
  fb = await run("facebook", { mediaUrls: img(3) }, (c) => (c.path === "acct/photos" && ++n === 2 ? no : undefined))
  check("ADVERSE: photo 2 is refused — no post with only some photos", fb.r.success === false && fb.to("acct/feed").length === 0, fb.r)
  fb = await run("facebook")
  check("[control] a text post goes to /feed", fb.r.success === true && fb.calls.length === 1 && fb.calls[0].path === "acct/feed", fb.calls)

  section("4  LinkedIn: register, upload the bytes, post the asset URN")
  let li = await run("linkedin", { mediaUrls: img(1) })
  const share = (calls: Call[]) => calls.find((c) => c.path.includes("ugcPosts"))?.body?.specificContent?.["com.linkedin.ugc.ShareContent"]
  check("photo: registerUpload, PUT, then ugcPosts with the asset URN (never the raw URL)", li.r.success === true && li.to("registerUpload").length === 1 && li.to("upload.li.test").length === 1 && share(li.calls)?.media?.[0]?.media === "urn:li:digitalmediaAsset:A1", li.calls)
  li = await run("linkedin", { mediaUrls: mp4 })
  check("video: asset status read before posting as VIDEO", li.r.success === true && li.to("v2/assets/A1").length === 1 && share(li.calls)?.shareMediaCategory === "VIDEO", li.calls)
  li = await run("linkedin", { mediaUrls: img(1) }, at("upload.li.test", no))
  check("ADVERSE: the upload fails — nothing posted", li.r.success === false && li.to("ugcPosts").length === 0, li.r)
  li = await run("linkedin")
  check("[control] a text post posts once, no upload", li.r.success === true && li.calls.length === 1 && share(li.calls)?.shareMediaCategory === "NONE", li.calls)

  section("5  carousels where the provider has them; a refusal where it does not")
  ig = await run("instagram", { mediaUrls: [...img(2), ...mp4] })
  check("Instagram: 3 child containers, a CAROUSEL container, one publish", ig.r.success === true && ig.calls.filter((c) => c.body?.is_carousel_item).length === 3 && ig.calls.find((c) => c.body?.media_type === "CAROUSEL")?.body?.children?.split(",").length === 3 && ig.to("media_publish").length === 1, ig.calls)
  li = await run("linkedin", { content: "Open house (Sat) #justlisted", mediaUrls: img(3) })
  const multi = li.calls.find((c) => c.path === "rest/posts")?.body
  check("LinkedIn: 3 images in one MultiImage post, reserved characters escaped, hashtag kept", li.r.success === true && multi?.content?.multiImage?.images?.length === 3 && multi?.commentary === "Open house \\(Sat\\) #justlisted", multi ?? li.r)
  for (const p of ["pinterest", "google_business"]) {
    const c = await run(p, { mediaUrls: img(2) })
    check(`${p}: two photos are refused with the reason, never one posted`, c.r.success === false && c.calls.length === 0 && /media files|only some/.test(c.r.error), c.r)
  }
  const mixed = await run("facebook", { mediaUrls: [...img(1), ...mp4] })
  check("Facebook: photos + video refused, not half-posted", mixed.r.success === false && mixed.calls.length === 0, mixed.r)
  const one = await run("pinterest", { mediaUrls: img(1) })
  check("[control] one photo still pins", one.r.success === true && one.calls.length === 1, one.r)

  section("6  TikTok, Google Business, YouTube")
  let tk = await run("tiktok", { content: "c".repeat(200), hashtags: ["tour"], mediaUrls: mp4 })
  check("TikTok: the whole caption with its hashtags, confirmed by status before success", tk.r.success === true && tk.to("video/init")[0]?.body?.post_info?.title === `${"c".repeat(200)}\n\n#tour` && tk.to("status/fetch").length >= 1 && tk.r.externalPostId === "777", tk.r)
  tk = await run("tiktok", { mediaUrls: mp4 }, at("status/fetch", { ok: true, data: { data: { status: "FAILED", fail_reason: "picture_size_check_failed" }, error: { code: "ok" } } }))
  check("ADVERSE: TikTok accepts then FAILS — reported failed with the reason", tk.r.success === false && /picture_size_check_failed/.test(tk.r.error), tk.r)
  tk = await run("tiktok", { mediaUrls: mp4 }, at("status/fetch", { ok: true, data: { data: { status: "PROCESSING_DOWNLOAD" }, error: { code: "ok" } } }))
  check("ADVERSE: never confirmed — outcome unknown, not success", tk.r.success === false && tk.r.outcomeUnknown === true, tk.r)
  let gb = await run("google_business", { content: "Sunday 1-3", hashtags: ["openhouse"], mediaUrls: img(1) })
  const gbody = gb.calls[0]?.body
  check("Google Business: hashtags kept; no button the user did not add", gb.r.success === true && gbody?.summary === "Sunday 1-3\n\n#openhouse" && !("callToAction" in (gbody ?? {})), gbody)
  gb = await run("google_business", {}, at("localPosts", { ok: true, data: { name: "accounts/1/locations/2/localPosts/9", state: "REJECTED" } }))
  check("ADVERSE: Google REJECTED the post — not a success", gb.r.success === false, gb.r)
  let yt = await run("youtube", { mediaUrls: mp4, privacyStatus: "public" })
  check("[control] YouTube upload stored as asked succeeds", yt.r.success === true && yt.r.externalPostId === "yt-1", yt.r)
  yt = await run("youtube", { mediaUrls: mp4, privacyStatus: "public" }, (c) => (c.method === "PUT" ? { ok: true, data: { id: "yt-2", status: { privacyStatus: "private" } } } : undefined))
  check("ADVERSE: YouTube stored it private instead of public — not a success", yt.r.success === false && /private/.test(yt.r.error), yt.r)
  yt = await run("youtube", { mediaUrls: [...mp4, `${CDN}/two.mp4`], privacyStatus: "public" })
  check("two videos refused, never only the first", yt.r.success === false && yt.calls.length === 0, yt.r)

  section("7  unanswered publish, ledger, connection scope, egress gate")
  x = await run("twitter", {}, at("2/tweets", { ok: false, error: "The operation was aborted due to timeout" }))
  check("an unanswered publish call is 'outcome unknown'", x.r.outcomeUnknown === true && /^Outcome unknown/.test(x.r.error), x.r)
  const db = memSupabase({ agent_action_ledger: [] }, { uuidIds: true, unique: { agent_action_ledger: [["idempotency_key"]] } })
  let sends = 0
  const go = () => pub.ledgerSocialPublish("tiktok", { content: "x", accessToken: "t", accountId: "a" }, { brokerageId: "b1", postId: "p1", cycle: "p1:tiktok:a" },
    async () => { sends++; return { success: false, platform: "tiktok", outcomeUnknown: true, externalPostId: "pub-9", error: "Outcome unknown — not confirmed." } }, { client: db })
  await go(); const again = await go()
  const row = db.tables.agent_action_ledger[0]
  check("unconfirmed is settled 'unknown' with the accepted handle, and the retry never re-sends", row?.status === "unknown" && row?.provider_ref === "pub-9" && sends === 1 && again.success === false, { status: row?.status, sends })
  const { SOCIAL_OAUTH_CONFIGS } = await load("lib/social/oauth-config.ts")
  // WORDING MOVED (wave 160 r2): the scope is `media.write`, from the one constant. Control: the list still posts text.
  check("X connect asks for the media scope the upload needs", SOCIAL_OAUTH_CONFIGS.twitter.scopes.includes("media.write") && SOCIAL_OAUTH_CONFIGS.twitter.scopes.includes("tweet.write"))
  const { mediaEgressVerdict } = await load("lib/video/media-variant-contract.ts")
  check("the egress gate lets a reel through to Instagram", mediaEgressVerdict("instagram", mp4).ok === true)
  check("[control] the egress gate still holds a text-only Instagram post and a photo on TikTok", !mediaEgressVerdict("instagram", []).ok && !mediaEgressVerdict("tiktok", img(1)).ok)

  section("8  the publish cron: one claim, per-channel results, no borrowed seats")
  const route = await load("app/api/cron/publish-social-posts/route.ts")
  const B = "brk-1", ME = "user-me", PEER = "user-peer"
  const acct = (id: string, platform: string, user: string) => ({ id, brokerage_id: B, user_id: user, platform, account_id: `${platform}-page`, access_token: `tok-${user}`, is_active: true })
  const post = (id: string, extra: Record<string, unknown>) => ({ id, brokerage_id: B, user_id: ME, content: "Just listed", media_urls: [], hashtags: [], status: "scheduled", approval_status: "approved", scheduled_for: "2020-01-01T00:00:00Z", error_count: 0, post_brief: null, ...extra })
  const world = (posts: unknown[]) => memSupabase({
    // FIXTURE MOVED (OI-W160-13): the publish cron now holds a visual post with no readable logo, so the workspace has one.
    brokerages: [{ id: B, plan_tier: "brokerage", status: "active", name: "Harbor Realty", logo_url: `${CDN}/logo.png` }],
    users: [{ id: ME, brokerage_id: B, user_type: "agent", status: "active", deleted_at: null }, { id: PEER, brokerage_id: B, user_type: "agent", status: "active", deleted_at: null }],
    agents: [{ id: "ag-me", user_id: ME, brokerage_id: B }],
    social_media_accounts: [acct("acct-fb", "facebook", ME), acct("acct-tw", "twitter", ME), acct("acct-peer", "facebook", PEER)],
    social_posts: posts as never[], social_publish_log: [], social_engagement_tracking: [], agent_action_ledger: [], api_response_logs: [], marketing_assets: [], ai_video_projects: [],
  }, { uuidIds: true, stampCreatedAt: true, unique: { agent_action_ledger: [["idempotency_key"]] } })
  const tick = async (w: MemClient, over?: (c: Call) => Reply | undefined) => {
    G.__PUB.db = w; G.__PUB.calls = []; G.__PUB.route = (c: Call) => over?.(c) ?? happy(c)
    const res = await route.GET(new Request("https://app.example.test/api/cron/publish-social-posts"))
    return (await res.json()) as { results: any[] }
  }
  const sent = (frag: string) => (G.__PUB.calls as Call[]).filter((c) => c.path.includes(frag)).length
  const rowOf = (w: MemClient) => w.tables.social_posts[0] as Record<string, any>

  let w = world([post("p-all", { platform: "all" })])
  let out = await tick(w, (c) => (c.path === "2/tweets" ? { ok: false, error: "HTTP 403 duplicate content" } : undefined))
  check("one channel of two refused: the post is NOT 'published', and says which went out and which did not", rowOf(w).status === "failed" && /posted to facebook/.test(rowOf(w).error_message) && /Not posted: twitter/.test(rowOf(w).error_message) && out.results[0]?.channels?.length === 2, { row: rowOf(w).status, msg: rowOf(w).error_message, out: out.results })
  rowOf(w).status = "scheduled"
  for (const l of w.tables.agent_action_ledger) (l as any).attempts ??= 1 // the live column defaults to 1; the fake has no defaults
  out = await tick(w)
  const receipts = w.tables.social_publish_log.filter((r: any) => r.platform === "facebook" && r.publish_status === "published").length
  check("retry: only the failed channel is sent (Facebook replays), one receipt, now published", sent("/feed") === 0 && sent("2/tweets") === 1 && receipts === 1 && rowOf(w).status === "published", { feed: sent("/feed"), tweets: sent("2/tweets"), receipts, status: rowOf(w).status, msg: rowOf(w).error_message })

  w = world([post("p-one", { platform: "facebook", social_account_id: "acct-fb" })])
  G.__PUB.db = w; G.__PUB.calls = []; G.__PUB.route = happy
  const req = () => route.GET(new Request("https://app.example.test/api/cron/publish-social-posts"))
  await Promise.all([req(), req()])
  check("two overlapping ticks: one provider post, and the row reads published", sent("/feed") === 1 && rowOf(w).status === "published", { feed: sent("/feed"), status: rowOf(w).status, msg: rowOf(w).error_message })

  w = world([post("p-peer", { platform: "facebook", social_account_id: "acct-peer" })])
  await tick(w)
  check("a post naming a COLLEAGUE's personal connection is refused, their token unused", (G.__PUB.calls as Call[]).filter((c) => c.connector === "meta").length === 0 && rowOf(w).status === "failed" && /* WORDING MOVED (wave 160 integration): the refusal is now postingAccountVerdict's */ /belongs to someone other than the post's author/.test(rowOf(w).error_message), { status: rowOf(w).status, msg: rowOf(w).error_message })
  w = world([post("p-own", { platform: "facebook", social_account_id: "acct-fb" })])
  await tick(w)
  check("[control] the author's own connection publishes", sent("/feed") === 1 && rowOf(w).status === "published", rowOf(w).error_message)

  const coord = await load("lib/social/coordinated-posting.ts")
  const held = world([post("p-fbv", { platform: "facebook", social_account_id: "acct-fb", status: "publishing" })])
  held.tables.agent_action_ledger.push({ id: "L1", brokerage_id: B, action: "marketing.social.publish", status: "unknown", outcome: "publish_failed", subject_id: "p-fbv", idempotency_key: "k", provider_ref: "video-55", created_at: "2026-01-01T00:00:00Z" })
  const rc = await coord.reconcileCoordinatedUnknownPublishes(held, { probe: async () => ({ kind: "absent" }) })
  check("an accepted-but-still-processing post is NOT released for a second send", rc.released === 0 && held.tables.social_posts[0].status === "publishing", rc)

  section("9  podcast: one episode at the host, and no success the host did not confirm")
  const tr = await load("lib/podcast/transistor-client.ts")
  const retry = await load("lib/podcast/distribution-retry.ts")
  const pdb = memSupabase({ agent_action_ledger: [], api_response_logs: [] }, { uuidIds: true, unique: { agent_action_ledger: [["idempotency_key"]] } })
  const ep = { apiKey: "k", showId: "1", title: "Market update", summary: "Notes", audioUrl: `${CDN}/e.mp3` }
  const host = (publish: Reply) => (c: Call): Reply => (c.method === "PATCH" ? publish : { ok: true, data: { data: { id: "ep-9" } } })
  const syn = async (id: string, publish: Reply) => { G.__PUB.db = pdb; G.__PUB.calls = []; G.__PUB.route = host(publish); return tr.syndicateEpisode(ep, { brokerageId: "b1", episodeId: id, client: pdb }) }
  const creates = () => (G.__PUB.calls as Call[]).filter((c) => c.path === "/v1/episodes").length
  let r = await syn("e1", { ok: false, error: "HTTP 503" })
  check("created but not published: reported as unknown, not success", r.ok === false && r.outcomeUnknown === true, r)
  check("…and the retry policy does not retry it", retry.classifyPodcastDistributionFailure(r.error) === "terminal")
  r = await syn("e1", { ok: true, data: {} })
  check("a second attempt creates NO second episode at the host", creates() === 0 && r.ok === false, { creates: creates(), r })
  r = await syn("e2", { ok: true, data: { data: { attributes: { status: "published" } } } })
  const first = creates()
  const replayed = await syn("e2", { ok: true, data: {} })
  check("[control] a confirmed episode succeeds once and a repeat replays it", r.ok === true && first === 1 && replayed.ok === true && replayed.episodeId === "ep-9" && creates() === 0, { r, replayed })
  const { stripComments } = await import("./strip-comments")
  const { readFileSync } = await import("node:fs")
  const src = (p: string) => stripComments(readFileSync(join(ROOT, p), "utf8"))
  const manual = src("app/actions/podcast-generation.ts")
  check("manual publish returns a failure when the host did not publish, and marks 'published' only after", /if \(!syndication\.ok\) return \{ success: false/.test(manual) && !/status: isScheduled \? "scheduled" : "published"/.test(manual))
  const preset = src("lib/podcast/orchestrate-podcast-preset-publish.ts")
  check("a preset stages rows the distributor reads ('queued', not 'pending')", /distribution_status: "queued"/.test(preset) && !/"pending"/.test(preset))
  const dist = src("app/api/cron/distribute-podcast-episodes/route.ts")
  check("a due scheduled episode is picked up", /\.in\("status", \["completed", "scheduled"\]\)/.test(dist))
  check("a skipped or earlier-failed channel keeps the episode from reading 'published'", (dist.match(/allSucceeded = false/g) ?? []).length >= 4)

  section("10  r2: podcast queue, caps, X scope, video by content type")
  const podcast = await load("app/api/cron/distribute-podcast-episodes/route.ts")
  const ep2 = (id: string, extra: Record<string, unknown>) => ({ id, brokerage_id: B, title: id, script: "s", audio_url: `${CDN}/e.mp3`, approval_status: "approved", published_at: null, publish_channels: ["spotify"], created_at: "2026-01-01T00:00:00Z", ...extra })
  const pod = memSupabase({ podcast_episodes: [...Array.from({ length: 10 }, (_, i) => ep2(`future-${i}`, { status: "scheduled", scheduled_at: "2099-01-01T00:00:00Z" })), ep2("due-1", { status: "completed", scheduled_at: null, created_at: "2026-02-01T00:00:00Z" })], podcast_distribution_log: [], podcast_distribution_channels: [], api_response_logs: [] }, { uuidIds: true })
  G.__PUB.db = pod; G.__PUB.calls = []; G.__PUB.route = happy
  const podRes = await (await podcast.GET(new Request("https://app.example.test/api/cron/distribute-podcast-episodes"))).json()
  check("ten future episodes do not starve the one that is due: processed = 1", podRes.results?.processed === 1, podRes.results)
  check("[control] the future ones are untouched", pod.tables.podcast_episodes.filter((e: any) => e.status === "scheduled").length === 10)

  x = await run("twitter", { mediaUrls: img(5) })
  check("X: a fifth photo is refused before anything is uploaded", x.r.success === false && x.calls.length === 0, { r: x.r, calls: x.calls.length })
  x = await run("twitter", { mediaUrls: img(4) })
  check("[control] X: four photos post", x.r.success === true && x.to("2/media/upload").length === 4, x.r)
  // STRICTER ASSERTION (wave 160 r3): the documented boundary from both sides, against the one constant that cites it (it pinned
  // 10, a review figure). 21 refused is the control.
  // WORDING MOVED (integration): the constant is module-private now; the same number is read from the publisher's source.
  const INSTAGRAM_CAROUSEL_MAX = Number(/const INSTAGRAM_CAROUSEL_MAX = (\d+)/.exec(readFileSync("lib/social/publisher.ts", "utf8"))?.[1])
  ig = await run("instagram", { mediaUrls: img(INSTAGRAM_CAROUSEL_MAX) })
  check("Instagram: a carousel at the documented maximum (20) posts", INSTAGRAM_CAROUSEL_MAX === 20 && ig.r.success === true && ig.to("media_publish").length === 1, ig.r)
  ig = await run("instagram", { mediaUrls: img(21) })
  check("[control] Instagram: the 21st item is refused before any call", ig.r.success === false && ig.calls.length === 0, { r: ig.r, calls: ig.calls.length })
  const lin = await run("linkedin", { mediaUrls: img(21) })
  check("LinkedIn: a twenty-first image is refused before any upload", lin.r.success === false && lin.calls.length === 0, lin.r)

  const oauth = await load("lib/social/oauth-config.ts")
  const OLD = "tweet.read tweet.write users.read offline.access"
  x = await run("twitter", { mediaUrls: img(1), grantedScope: OLD })
  check("a connection without the upload scope says 'reconnect X to post media', nothing sent", x.r.success === false && /reconnect X to post media/.test(x.r.error) && x.calls.length === 0, x.r)
  x = await run("twitter", { grantedScope: OLD })
  check("[control] …and its text-only post still goes", x.r.success === true && x.calls.length === 1, x.r)
  x = await run("twitter", { mediaUrls: img(1), grantedScope: `${OLD} ${oauth.X_MEDIA_SCOPE ?? "media.write"}` })
  check("the constant is media.write, and a connection granted it posts the photo", x.r.success === true && oauth.X_MEDIA_SCOPE === "media.write", x.r)
  x = await run("twitter", { mediaUrls: img(1) }, at("2/media/upload", { ok: false, status: 403, error: "HTTP 403 forbidden" }))
  check("X refuses the upload as forbidden: the reason says reconnect", x.r.success === false && /reconnect X to post media/.test(x.r.error), x.r)

  // FIXTURE MOVED (wave 160 r3): the kind comes from the media record, not from a fetch of the file.
  const assets = (rows: Array<Record<string, unknown>>) => memSupabase({ api_response_logs: [], ai_video_projects: [], listing_media: [], marketing_assets: rows.map((r, i) => ({ id: `a${i}`, brokerage_id: "brk-k", approval_status: "approved", ...r })), agent_action_ledger: [] }, { uuidIds: true, unique: { agent_action_ledger: [["idempotency_key"]] } })
  const asTenant = async (db: MemClient, platform: string, mediaUrls: string[], extra: Record<string, unknown> = {}, over?: (c: Call) => Reply | undefined) => {
    G.__PUB.db = db; G.__PUB.calls = []; G.__PUB.route = (c: Call) => over?.(c) ?? happy(c)
    const r = await pub.publishToSocialPlatform(platform, { content: "News", mediaUrls, accessToken: "tok", accountId: "acct", poll: { intervalMs: 0, attempts: 3 }, ...extra }, { brokerageId: "brk-k", postId: "k1", cycle: `k1:${platform}:${mediaUrls[0]}` })
    const calls = G.__PUB.calls as Call[]
    return { r, calls, fetched: calls.filter((c) => c.connector === "asset-download").length, to: (f: string) => calls.filter((c) => c.path.includes(f)) }
  }
  const BARE = `${CDN}/asset/9f2c`
  let k = await asTenant(assets([{ asset_url: BARE, asset_type: "video" }]), "facebook", [BARE])
  check("R19: an extension-less video is known from its media record — /videos, and the file is never fetched", k.r.success === true && k.to("acct/videos").length === 1 && k.fetched === 0, { r: k.r, fetched: k.fetched })
  k = await asTenant(assets([{ asset_url: BARE, asset_type: "image" }]), "facebook", [BARE])
  check("[control] an extension-less record of a photo goes to /photos", k.r.success === true && k.to("acct/photos").length === 1, k.r)
  k = await asTenant(assets([]), "facebook", [BARE])
  check("R20: nothing knows what it is — held with the reason, no fetch, no provider call", k.r.success === false && k.r.held === true && /cannot be told/.test(k.r.error) && k.calls.length === 0, { r: k.r, calls: k.calls.length })
  k = await asTenant(assets([]), "facebook", [BARE], { kinds: ["video"] })
  check("a stored kind passed in is never overwritten", k.r.success === true && k.to("acct/videos").length === 1 && k.fetched === 0, k.r)
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://proj.example.test"
  const ours = "https://proj.example.test/storage/v1/object/public/media/brk-k/9f2c"
  const stored = Object.assign(assets([]), { storage: { from: () => ({ info: async () => ({ data: { contentType: "video/mp4" }, error: null }) }) } })
  k = await asTenant(stored, "facebook", [ours])
  check("our storage object's metadata answers next, read through the storage API", k.r.success === true && k.to("acct/videos").length === 1 && k.fetched === 0, k.r)

  section("11  r2: polling budget, unknown channels, one receipt, held rows")
  const t0 = Date.now()
  ig = await run("instagram", { mediaUrls: mp4, poll: { intervalMs: 5, attempts: 2000 }, deadline: t0 + 60 }, (c) => (isPoll(c) ? { ok: true, data: { status_code: "IN_PROGRESS" } } : undefined))
  check("polling stops at the run's deadline: not published, safe to try again", ig.r.success === false && ig.r.deferred === true && ig.to("media_publish").length === 0 && Date.now() - t0 < 5000, { r: ig.r, ms: Date.now() - t0 })

  const realNow = Date.now
  w = world([post("p-slow", { platform: "instagram", social_account_id: "acct-ig", media_urls: mp4 })])
  w.tables.social_media_accounts.push(acct("acct-ig", "instagram", ME) as never)
  let skew = 0
  Date.now = () => realNow() + skew
  try { await tick(w, (c) => { if (c.connector === "meta" && isPoll(c)) { skew = 600_000; return { ok: true, data: { status_code: "IN_PROGRESS" } } } return undefined }) } finally { Date.now = realNow }
  check("the cron leaves a still-processing post scheduled for later, not failed and not stuck 'publishing'", rowOf(w).status === "scheduled" && Date.parse(rowOf(w).scheduled_for) > realNow(), { status: rowOf(w).status, at: rowOf(w).scheduled_for, msg: rowOf(w).error_message })

  const lost = () => { const wx = world([post("p-un", { platform: "all" })]); return wx }
  w = lost()
  await tick(w, (c) => (c.path === "2/tweets" ? { ok: false, error: "The operation was aborted due to timeout" } : undefined))
  const msg = String(rowOf(w).error_message)
  check("an unknown channel is 'outcome unknown, checking', never under 'Not posted:'", rowOf(w).status === "publishing" && /Outcome unknown, checking: twitter/.test(msg) && !/Not posted:[^.]*twitter/.test(msg), { status: rowOf(w).status, msg })
  const solved = await coord.reconcileCoordinatedUnknownPublishes(w, { probe: async () => ({ kind: "found", providerRef: "tw-found" }) })
  check("the reconciler resolves that channel of an 'all' post", solved.found === 1 && rowOf(w).status === "published" && w.tables.social_publish_log.filter((l: any) => l.platform === "twitter" && l.publish_status === "published").length === 1, { solved, status: rowOf(w).status })
  w = lost()
  await tick(w, (c) => (c.path === "2/tweets" ? { ok: false, error: "The operation was aborted due to timeout" } : undefined))
  await coord.reconcileCoordinatedUnknownPublishes(w, { probe: async () => ({ kind: "indeterminate", why: "cannot ask" }) })
  check("[control] a provider that cannot say leaves it held, not published", rowOf(w).status === "publishing", rowOf(w).status)

  w = world([post("p-dup", { platform: "facebook", social_account_id: "acct-fb" })])
  await tick(w)
  rowOf(w).status = "scheduled" // the status flip was lost
  await tick(w)
  const dup = w.tables.social_publish_log.filter((l: any) => l.publish_status === "published").length
  check("a replay after a lost status flip writes no second receipt and no second post", dup === 1 && sent("/feed") === 0 && rowOf(w).status === "published", { dup, status: rowOf(w).status })

  const heldWorld = () => {
    const posts = [post("p-h", { platform: "facebook", social_account_id: "acct-fb" })]
    return memSupabase({ social_posts: posts as never[], social_publish_log: [], notifications: [], agent_action_ledger: [], api_response_logs: [], marketing_assets: [], ai_video_projects: [] }, { uuidIds: true, missingTables: ["users"] })
  }
  w = heldWorld()
  await tick(w)
  check("an unverifiable seat leaves the head of the queue, unposted, and its author is told", sent("/feed") === 0 && rowOf(w).status === "scheduled" && Date.parse(rowOf(w).scheduled_for) > Date.now() && w.tables.notifications.length === 1, { at: rowOf(w).scheduled_for, told: w.tables.notifications.length })
  out = await tick(w)
  check("…and the next tick does not pick it up again", out.results === undefined || out.results.length === 0, out.results)
  for (let i = 0; i < 8; i++) { rowOf(w).scheduled_for = "2020-01-01T00:00:00Z"; await tick(w) }
  check("…and it expires: closed as failed after eight tries, author told once more", rowOf(w).status === "failed" && rowOf(w).error_count === 8 && w.tables.notifications.length === 2, { status: rowOf(w).status, n: rowOf(w).error_count, told: w.tables.notifications.length })

  section("12  r2: the company-channel publish claims the draft first")
  const staff = await load("app/actions/superadmin/platform-social.ts")
  const drafts = () => memSupabase({ users: [{ id: "staff-1", email: "s@example.test" }], platform_social_drafts: [{ id: "d1", channel: "facebook", angle: "a", content: "News", hashtags: "", status: "approved", media_type: "text", video_url: null, permalink: null }], superadmin_audit_log: [], api_response_logs: [] }, { uuidIds: true })
  const publish = async (wx: MemClient, over?: (c: Call) => Reply | undefined) => { G.__PUB.db = wx; G.__PUB.route = (c: Call) => over?.(c) ?? happy(c); return staff.publishProductDraftAction({ id: "d1" }) }
  let dw = drafts(); G.__PUB.calls = []
  const both = await Promise.all([publish(dw), publish(dw)])
  check("two clicks at once: one provider post", sent("feed") === 1 && both.filter((b) => b.ok).length === 1 && dw.tables.platform_social_drafts[0].status === "posted", { sends: sent("feed"), both })
  dw = drafts(); G.__PUB.calls = []
  await publish(dw, at("feed", { ok: false, error: "The operation was aborted due to timeout" }))
  await publish(dw)
  check("an unanswered publish keeps the claim: the next click sends nothing", sent("feed") === 1 && dw.tables.platform_social_drafts[0].status === "approved", sent("feed"))
  dw = drafts(); G.__PUB.calls = []
  await publish(dw, at("feed", no))
  const retried = await publish(dw)
  check("[control] a plain refusal releases the claim and the retry publishes", retried.ok === true && sent("feed") === 2, retried)

  section("13  r3: Instagram's daily limit, every fan-out channel, time budget, crop warning, Transistor")
  const limit = (used: number) => (c: Call): Reply | undefined => (c.path.endsWith("content_publishing_limit") ? { ok: true, data: { data: [{ quota_usage: used, config: { quota_total: 50 } }] } } : undefined)
  ig = await run("instagram", { mediaUrls: img(1) }, limit(50))
  check("R10: at 50 published in 24 h the 51st is deferred with the reason, nothing built", ig.r.success === false && ig.r.deferred === true && ig.r.error === "Instagram's daily limit of 50 posts is reached; this goes out when it resets" && ig.calls.length === 1, ig.r)
  ig = await run("instagram", { mediaUrls: img(1) }, limit(49))
  check("[control] the 50th goes out, after the limit was read", ig.r.success === true && ig.calls[0].path.endsWith("content_publishing_limit") && ig.to("media_publish").length === 1, ig.calls.map((c) => c.path))
  ig = await run("instagram", { mediaUrls: img(1) }, at("content_publishing_limit", no))
  check("a limit that cannot be read sends nothing and says so", ig.r.success === false && ig.r.deferred === true && /could not be checked/.test(ig.r.error) && ig.to("media_publish").length === 0, ig.r)
  w = world([post("p-ig51", { platform: "instagram", social_account_id: "acct-ig", media_urls: img(1) })])
  w.tables.social_media_accounts.push(acct("acct-ig", "instagram", ME) as never)
  await tick(w, limit(50))
  check("R26: through the cron the 51st stays scheduled about an hour on, reason on the post, no attempt spent", sent("media_publish") === 0 && rowOf(w).status === "scheduled" && Date.parse(rowOf(w).scheduled_for) > Date.now() + 50 * 60_000 && /daily limit of 50/.test(rowOf(w).error_message) && w.tables.agent_action_ledger.length === 0, { status: rowOf(w).status, msg: rowOf(w).error_message })

  w = world([post("p-fan", { platform: "all", media_urls: img(1) })])
  w.tables.social_media_accounts.push(acct("acct-li", "linkedin", ME) as never, acct("acct-ig", "instagram", ME) as never)
  let late = 0
  Date.now = () => realNow() + late
  try { await tick(w, (c) => { if (c.path === "2/tweets") { late = 400_000; return { ok: false, error: "The operation was aborted due to timeout" } } return undefined }) } finally { Date.now = realNow }
  await coord.reconcileCoordinatedUnknownPublishes(w, { probe: async () => ({ kind: "found", providerRef: "tw-found" }) })
  check("R29: channels never reached keep the row scheduled and are named — not 'published'", rowOf(w).status === "scheduled" && /Still to send: [^.]*linkedin/.test(rowOf(w).error_message) && /Still to send: [^.]*instagram/.test(rowOf(w).error_message), { status: rowOf(w).status, msg: rowOf(w).error_message })
  for (const l of w.tables.agent_action_ledger) (l as any).attempts ??= 1
  await tick(w)
  check("[control] the next tick sends only those, and the row reads published", sent("2/tweets") === 0 && sent("/feed") === 0 && sent("media_publish") === 1 && rowOf(w).status === "published", { status: rowOf(w).status, msg: rowOf(w).error_message })

  const slow = await run("linkedin", { mediaUrls: img(2), deadline: Date.now() + 10_000 })
  check("too little time left: no download is started, the claim is handed back", slow.r.deferred === true && slow.calls.length === 0, { r: slow.r, calls: slow.calls.length })
  w = world([post("p-late", { platform: "twitter", social_account_id: "acct-tw", media_urls: img(2) })])
  late = 0
  Date.now = () => realNow() + late
  G.__PUB.onDisclose = () => { late = 200_000 }
  try { await tick(w) } finally { Date.now = realNow; G.__PUB.onDisclose = undefined }
  check("a post claimed late in the run goes back to 'scheduled' — nothing is left in 'publishing'", rowOf(w).status === "scheduled" && sent("2/media/upload") === 0 && w.tables.social_posts.every((p: any) => p.status !== "publishing"), { status: rowOf(w).status, msg: rowOf(w).error_message })

  const five = [1, 2, 3, 4, 5].map((i) => `${CDN}/s${i}.jpg`)
  const shaped = (odd: number[]) => assets(five.map((u, i) => ({ asset_url: u, asset_type: "image", metadata: { width: 1080, height: odd.includes(i + 1) ? 1920 : 1080 } })))
  k = await asTenant(shaped([3, 5]), "instagram", five)
  check("mixed shapes: it posts and says which slides Instagram will crop", k.r.success === true && k.r.warning === "Instagram will crop slides 3 and 5 to the first slide's shape", k.r)
  k = await asTenant(shaped([]), "instagram", five)
  check("[control] one shape: no warning", k.r.success === true && k.r.warning === undefined, k.r)
  w = world([post("p-crop", { platform: "instagram", social_account_id: "acct-ig", media_urls: five })])
  w.tables.social_media_accounts.push(acct("acct-ig", "instagram", ME) as never)
  w.tables.marketing_assets.push(...(shaped([3]).tables.marketing_assets.map((a: any) => ({ ...a, brokerage_id: B })) as never[]))
  w.tables.notifications ??= []
  await tick(w)
  check("through the cron the warning is on the post and the author is told", rowOf(w).status === "published" && /crop slide 3 /.test(rowOf(w).error_message) && w.tables.notifications.length === 1, { status: rowOf(w).status, msg: rowOf(w).error_message })

  const r16 = await syn("e-nostatus", { ok: true, data: { data: { attributes: {} } } })
  check("R16: a Transistor 200 that names no status is unknown, not published", r16.ok === false && r16.outcomeUnknown === true, r16)

  section("14  r4: a disconnected channel, deferrals and the three-attempt cap, unchecked shapes, the reaper")
  const due = () => { rowOf(w).scheduled_for = "2020-01-01T00:00:00Z"; for (const l of w.tables.agent_action_ledger) (l as any).attempts ??= 1 }
  const fanThenDisconnect = async (remove: boolean) => {
    w = world([post("p-gone", { platform: "all", media_urls: img(1) })])
    w.tables.social_media_accounts.push(acct("acct-li", "linkedin", ME) as never)
    let t = 0
    Date.now = () => realNow() + t
    try { await tick(w, (c) => { if (c.path === "2/tweets") t = 400_000; return undefined }) } finally { Date.now = realNow }
    if (remove) w.tables.social_media_accounts.splice(w.tables.social_media_accounts.findIndex((a: any) => a.id === "acct-li"), 1)
    else (w.tables.social_media_accounts.find((a: any) => a.id === "acct-li") as any).is_active = false
    due(); await tick(w)
  }
  await fanThenDisconnect(false)
  check("a channel disconnected before it was reached: the row is not 'published', waits, and names it", rowOf(w).status === "scheduled" && /Not posted: linkedin was disconnected before it was reached/.test(rowOf(w).error_message), { status: rowOf(w).status, msg: rowOf(w).error_message })
  ;(w.tables.social_media_accounts.find((a: any) => a.id === "acct-li") as any).is_active = true
  due(); await tick(w)
  check("[control] reconnected: only that channel is sent and the row reads published", rowOf(w).status === "published" && sent("/feed") === 0 && sent("2/tweets") === 0 && (G.__PUB.calls as Call[]).some((c) => c.connector === "linkedin"), { status: rowOf(w).status, msg: rowOf(w).error_message })
  await fanThenDisconnect(true)
  check("a connection that no longer exists: partly published, naming the channel", rowOf(w).status === "failed" && /Partly published/.test(rowOf(w).error_message) && /linkedin was disconnected before it was reached/.test(rowOf(w).error_message), { status: rowOf(w).status, msg: rowOf(w).error_message })

  const fanRec = world([post("p-rec", { platform: "all", status: "publishing", post_brief: { fan_out: [{ platform: "facebook", id: "acct-fb", ref: "facebook-page" }, { platform: "linkedin", id: "acct-li", ref: "linkedin-page" }] } })])
  fanRec.tables.agent_action_ledger.push({ id: "F1", brokerage_id: B, action: "marketing.social.publish", status: "unknown", outcome: "publish_failed", subject_id: "p-rec", idempotency_key: "x:p-rec:facebook:facebook-page", created_at: "2026-01-01T00:00:00Z" } as never)
  fanRec.tables.social_media_accounts.splice(fanRec.tables.social_media_accounts.findIndex((a: any) => a.id === "acct-tw"), 1)
  await coord.reconcileCoordinatedUnknownPublishes(fanRec, { probe: async () => ({ kind: "found", providerRef: "fb-found" }) })
  const rr = fanRec.tables.social_posts[0] as any
  check("the reconciler judges the recorded channels too", rr.status === "failed" && /linkedin was disconnected before it was reached/.test(rr.error_message), { status: rr.status, msg: rr.error_message })

  const five429 = async (platform: string, refuse: (c: Call) => Reply | undefined, acc: string, extra: Record<string, unknown> = {}) => {
    w = world([post("p-def", { platform, social_account_id: acc, ...extra })])
    w.tables.social_media_accounts.push(acct("acct-ig", "instagram", ME) as never)
    for (let i = 0; i < 5; i++) { due(); await tick(w, refuse) }
    const waiting = rowOf(w).status
    due(); await tick(w)
    return { waiting, status: rowOf(w).status, msg: rowOf(w).error_message, ledger: w.tables.agent_action_ledger.map((l: any) => [l.status, l.attempts, l.outcome]) }
  }
  let d = await five429("instagram", limit(50), "acct-ig", { media_urls: img(1) })
  check("five daily-limit deferrals, then it posts when the limit resets", d.waiting === "scheduled" && d.status === "published", d)
  d = await five429("twitter", (c) => (c.path === "2/tweets" ? { ok: false, status: 429, error: "Too Many Requests" } : undefined), "acct-tw")
  check("five provider 429s spend no attempt: then it posts", d.waiting === "scheduled" && d.status === "published", d)
  let k5 = 0
  w = world([post("p-clock", { platform: "twitter", social_account_id: "acct-tw", media_urls: img(1) })])
  for (; k5 < 5; k5++) {
    due()
    let t = 0
    Date.now = () => realNow() + t
    G.__PUB.onDisclose = () => { t = 200_000 }
    try { await tick(w) } finally { Date.now = realNow; G.__PUB.onDisclose = undefined }
  }
  const released = { status: rowOf(w).status, ledger: w.tables.agent_action_ledger.map((l: any) => [l.status, l.outcome]) }
  const { reapStuckSocialPosts } = await load("lib/marketing/stuck-social-post-reaper.ts")
  w.tables.notifications ??= []
  const reaped = await reapStuckSocialPosts(B, w, { now: new Date(realNow() + 3 * 3600_000) })
  check("the hour-old reaper never fails a released post (it is 'scheduled', reaped 0)", released.status === "scheduled" && reaped.reaped === 0 && rowOf(w).status === "scheduled", { released, reaped })
  due(); await tick(w)
  check("five released time budgets spend no attempt: then it posts", rowOf(w).status === "published", { status: rowOf(w).status, msg: rowOf(w).error_message })
  const stale = world([post("p-hung", { platform: "facebook", status: "publishing", updated_at: "2026-01-01T00:00:00Z" })])
  const reapedStale = await reapStuckSocialPosts(B, stale, { now: new Date() })
  check("[control] the reaper still fails an hour-old 'publishing' post", reapedStale.reaped === 1, reapedStale)
  w = world([post("p-bad", { platform: "twitter", social_account_id: "acct-tw" })])
  const refusals = [] as string[]
  for (let i = 0; i < 4; i++) { rowOf(w).status = "scheduled"; due(); await tick(w, (c) => (c.path === "2/tweets" ? { ok: false, status: 403, error: "HTTP 403 forbidden" } : undefined)); refusals.push(String(sent("2/tweets"))) }
  check("[control] a real refusal still stops after three tries", refusals.join("") === "1110", refusals)
  w = world([post("p-96", { platform: "instagram", social_account_id: "acct-ig", media_urls: img(1), post_brief: { deferrals: 95 } })])
  w.tables.social_media_accounts.push(acct("acct-ig", "instagram", ME) as never)
  w.tables.notifications ??= []
  await tick(w, limit(50))
  check("deferrals are bounded: the 96th closes the post and tells the author", rowOf(w).status === "failed" && w.tables.notifications.length === 1, { status: rowOf(w).status, told: w.tables.notifications.length })

  w = world([post("p-96all", { platform: "all", media_urls: img(1), post_brief: { deferrals: 95 } })])
  w.tables.social_media_accounts.push(acct("acct-ig", "instagram", ME) as never)
  w.tables.notifications ??= []
  await tick(w, limit(50))
  const told = w.tables.notifications[0] as any
  check("a 'post to every platform' row closed on the bound tells the author what was not sent and why", rowOf(w).status === "failed" && w.tables.notifications.length === 1 && told?.body === "Not posted to instagram: closed after 96 waits for a provider limit.", { status: rowOf(w).status, body: told?.body, msg: rowOf(w).error_message })

  const NOTE = "Slide shapes not checked: Instagram crops every slide to the first one's shape"
  k = await asTenant(assets(five.map((u) => ({ asset_url: u, asset_type: "image" }))), "instagram", five)
  check("slides with no stored dimensions: posted with the note, never as cleanly checked", k.r.success === true && k.r.warning === NOTE, k.r)
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://proj.example.test"
  const own = [1, 2].map((i) => `https://proj.example.test/storage/v1/object/public/listing-media/p${i}.jpg`)
  const withStorage = (dims: Array<object | undefined>) => Object.assign(assets([]), { storage: { from: () => ({ info: async (p: string) => ({ data: { contentType: "image/jpeg", metadata: dims[p.startsWith("p1") ? 0 : 1] }, error: null }) }) } })
  k = await asTenant(withStorage([{ width: 1080, height: 1080 }, { width: 1080, height: 1920 }]), "instagram", own)
  check("dimensions in the storage object's metadata are used", k.r.warning === "Instagram will crop slide 2 to the first slide's shape", k.r)

  console.log(`\nwave160-pub-guard: ${passed} passed, ${failed} failed — SIMULATED (no provider, no network, no database)`)
  process.exit(failed ? 1 : 0)
}
main().catch((e) => { console.error(e); process.exit(1) })
