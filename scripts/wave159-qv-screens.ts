/**
 * WAVE 159 · ROUND QZ · LANE QV — renders of the Video Studio and the Z17 artifact preview (the scripts/wave159-qu0-screens.ts
 * pattern).
 *
 * WHAT IS RENDERED (said plainly): a COMPONENT RENDER, NOT A LIVE APP. The REAL AppShell around the REAL Video staging client
 * (app/dashboard/marketing/video-staging/staging-client.tsx VideoStagingClient) with the REAL VideoStudioPanel opened inside the
 * video's card — where the client puts it once "Open in Video Studio" is pressed (React never hydrates here, so the press is not
 * driven: the panel's markup is placed at that spot and the button the open state hides is removed). Every fact the panel shows
 * is the REAL lib/video/video-staging.ts openVideoStudio answer, read over scripts/in-memory-supabase.ts: the AI stock presenter
 * checked by the REAL lib/did/speech-route.ts checkTwinGrant, a cut saved by the REAL saveVideoStudioCut, the four frames queued by
 * the REAL requestStudioFormatRenders and read back through the ONE rendition reader. The finished frames are SIMULATED: a stand-in
 * worker marks them done, each stored "file" is a SIMULATED MP4 of its frame's size, and each thumbnail is a SIMULATED PNG drawn
 * here. The Z17 preview card is the REAL lib/documents/artifact-producer.ts produceArtifact output (the stored PNG's own bytes),
 * and the email/portal variants come from the REAL artifactChannelVariantsFor; in the browser the variant's thumbnail link is
 * answered by the REAL lib/storage/signed-doc-url.ts openDocumentReference (the recipient's grant, no session), whose signed
 * location is served the stored bytes. Stubbed: the session, the badge fetch, server actions (inert), the command palette,
 * inbox slide-out, banners and voice overlay (render nothing), the header's search / user menu / bell (placeholders), storage
 * signing (a SIMULATED URL), and every provider. Every name is fake. Nothing is sent, posted or spent.
 *
 * MEASURED in the browser (printed, and written to INDEX.tsv): sideways scroll (scrollWidth), form controls with no accessible
 * name, tap targets under 36 px tall among the studio's controls, images that did not load, and the frame previews' aspect ratios.
 *
 * Writes ONLY under W159QV_SHOTS (default os.tmpdir()/wave159-qv-ux) — never inside the repository.
 * Run: W159QV_SHOTS=<dir> W159QV_FONTS=<dir> PLAYWRIGHT_BROWSERS_PATH=/opt/pw-browsers \
 *      NODE_OPTIONS=--max-old-space-size=3072 npx tsx scripts/wave159-qv-screens.ts
 */
import { registerHooks } from "node:module"
import { readFileSync, existsSync, statSync, mkdirSync, writeFileSync } from "node:fs"
import { pathToFileURL } from "node:url"
import { join, dirname, basename } from "node:path"
import { tmpdir } from "node:os"
import { memSupabase, type Row } from "./in-memory-supabase"
import { makeSimulatedPlaybackFetch, simulatedMp4 } from "./simulated-playback-fetch"

const ROOT = process.cwd()
const OUT = process.env.W159QV_SHOTS || join(tmpdir(), "wave159-qv-ux")
const FONTS = process.env.W159QV_FONTS || ""
mkdirSync(OUT, { recursive: true })
const LABEL = "Component render, not a live app · SIMULATED frames and files"

const G = globalThis as any
G.__QVS = { React: null as any, pathname: "/dashboard/marketing/video-staging", auth: null as any, badge: undefined as any, stubAssistant: false, mem: null as any }
const S = "globalThis.__QVS"
G.fetch = async (u: unknown) => { throw new Error(`SIMULATED: no network in the QV renders (${String(u)})`) }
const nothing = (name: string) => `export function ${name}() { return null }`
const BY_SPEC: Record<string, string> = {
  "server-only": "export{}",
  "next/link": `export default function Link(p) { const R = ${S}.React; const { href, children, prefetch, replace, scroll, shallow, passHref, legacyBehavior, ...rest } = p; return R.createElement('a', { ...rest, href: typeof href === 'string' ? href : String(href?.pathname ?? '') }, children) }`,
  "next/navigation": `export const usePathname = () => ${S}.pathname; export const useRouter = () => ({ push() {}, replace() {}, refresh() {}, prefetch() {}, back() {} }); export const useSearchParams = () => new URLSearchParams(); export function redirect(){ throw new Error('redirect') }`,
  "next/cache": "export function revalidatePath(){} export function revalidateTag(){}",
  "swr": `export default function useSWR() { return { data: ${S}.badge, error: undefined, isLoading: false, isValidating: false, mutate() {} } }; export const mutate = () => {}; export function useSWRConfig() { return { mutate() {} } }`,
  "@/lib/auth/useAuth": `export function useAuth() { return ${S}.auth }; export default useAuth`,
  "@/app/components/layout/app-shell": nothing("CommandPalette"),
  "@/app/components/features/agent-assistant/voice-assistant-overlay": nothing("VoiceAssistantOverlay"),
  "@/app/components/notifications/notification-bell": `export function NotificationBell() { const R = ${S}.React; return R.createElement('span', { className: 'inline-flex h-9 w-9 items-center justify-center rounded-full text-muted-foreground', 'aria-label': 'Notifications (placeholder)' }, '•') }`,
  "@/lib/supabase/service": `export function createServiceClient(){ return ${S}.mem }`,
  "@/lib/supabase/server": `export async function createClient(){ return ${S}.mem }`,
  "@/lib/ai/generate": `export async function generateAIText(){ return { text: "" } }`,
  "@/lib/kernel/missions": "export async function activeMissionsFor(){ return { active: [], readRefused: null } }",
  "@/lib/kernel/manager-signals": "export async function publishManagerSignal(){ return { signalId: 'sig-simulated' } }",
  "@/lib/kernel/action-ledger": "export async function withActionLedger(ctx, body){ return body() } export async function ledgerSessionAction(ctx, run){ return run() }",
  "@/lib/kernel/autonomy-budgets": `export async function consumeAutonomyEnvelope(){ return { allowed: false, reason: "SIMULATED" } } export async function releaseAutonomyEnvelope(){ return { ok: true } }`,
}
const BY_PARENT: Record<string, Record<string, string>> = {
  "app-shell.tsx": { "./unified-inbox-slideout": nothing("UnifiedInboxSlideOut"), "./impersonation-banner": nothing("ImpersonationBanner"), "./tos-reacceptance-banner": nothing("TosReacceptanceBanner") },
  "header.tsx": {
    "./global-search": `export function GlobalSearch() { const R = ${S}.React; return R.createElement('div', { className: 'flex h-10 w-full items-center rounded-xl border border-border bg-card px-3 text-sm text-muted-foreground' }, 'Search… (placeholder)') }`,
    "./user-menu": `export function UserMenu() { const R = ${S}.React; return R.createElement('span', { className: 'inline-flex h-9 w-9 items-center justify-center rounded-full bg-muted text-xs font-semibold text-foreground', 'aria-label': 'Account menu (placeholder)' }, 'DS') }`,
  },
}
const ASSISTANT_STUB = `export function PageContextAssistant() { const R = ${S}.React; return R.createElement('button', { 'aria-label': 'Open AI Assistant (stand-in: same box and marker as internal-ai-assistant.tsx)', 'data-floating-launcher': '', style: { position: 'fixed', bottom: '24px', right: '24px', zIndex: 9999, width: '52px', height: '52px', borderRadius: '50%', background: '#4f46e5', color: '#fff', border: 0 } }, '✦') }`
const dataUrl = (c: string) => `data:text/javascript,${encodeURIComponent(c)}`
function aliasPath(rel: string): string | null {
  for (const c of [rel, `${rel}.ts`, `${rel}.tsx`, `${rel}/index.ts`, `${rel}/index.tsx`]) { const p = join(ROOT, c); if (existsSync(p) && !statSync(p).isDirectory()) return p }
  return null
}
/** A "use server" file's exports, inert — the render never calls a server action. */
function actionStub(file: string): string {
  const names = new Set<string>()
  for (const m of readFileSync(file, "utf8").matchAll(/export\s+(?:async\s+)?(?:function|const|let)\s+([A-Za-z0-9_$]+)/g)) names.add(m[1])
  return [...names].map((n) => `export const ${n} = async () => ({ ok: false, success: false, allowed: false, error: "render stub" })`).join("\n") || "export {}"
}
registerHooks({
  resolve(spec: string, ctx: any, next: any) {
    if (BY_SPEC[spec] !== undefined) return { url: dataUrl(BY_SPEC[spec]), shortCircuit: true }
    if (spec === "@/app/components/shared/page-context-assistant" && G.__QVS.stubAssistant) return { url: dataUrl(ASSISTANT_STUB), shortCircuit: true }
    const parentUrl = String(ctx.parentURL ?? "").split("?")[0]
    const parent = basename(parentUrl)
    if (spec.startsWith("./") && BY_PARENT[parent]?.[spec] !== undefined) return { url: dataUrl(BY_PARENT[parent][spec]), shortCircuit: true }
    if (spec === "./actions" && /\/video-staging\/staging-client\.tsx$/.test(parentUrl)) return { url: dataUrl(actionStub(join(ROOT, "app/dashboard/marketing/video-staging/actions.ts"))), shortCircuit: true }
    if (spec.startsWith("@/app/actions/")) { const a = aliasPath(spec.slice(2)); if (a) return { url: dataUrl(actionStub(a)), shortCircuit: true } }
    if (spec.startsWith("@/components/")) { const a = aliasPath(`components/${spec.slice(13)}`) ?? aliasPath(`app/components/${spec.slice(13)}`); if (a) return next(pathToFileURL(a).href, ctx) }
    const a = spec.startsWith("@/") ? aliasPath(spec.slice(2)) : null
    return a ? next(pathToFileURL(a).href, ctx) : next(spec, ctx)
  },
})
delete process.env.AI_GATEWAY_API_KEY
process.env.SECRETS_ENCRYPTION_KEY = process.env.SECRETS_ENCRYPTION_KEY || "wave159-qv-screens-test-key-not-a-secret"

// ── Fake data (clearly fake; fixed instants, no wall clock) ───────────────────────────────────────────────────────────────
const U = (n: number) => `00000000-0000-4000-8000-${n.toString(16).padStart(12, "0")}`
const T1 = U(0xb1), USER1 = U(0xb11), AGENT1 = U(0xb12), CONTACT1 = U(0xc1), BOOK = U(0x1b1)
const V_BROAD = U(0xd1), V_STREET = U(0xd3), V_CONTACT = U(0xd2)
const NOW = new Date("2026-12-10T15:00:00.000Z")
const ORIGIN = "https://app.example.test"
const BRAND = "Harbor & Pine Realty (sample)", BRAND_COLOR = "#1f4e79"
const SCRIPT = "Thinking about selling this spring? Inventory in Pace is up and homes are moving faster. Buyers are back, and pricing right matters more than ever. Call me today for your free home value review."
const RATIO_SIZE: Record<string, [number, number]> = { vertical_9x16: [1080, 1920], portrait_4x5: [1080, 1350], square_1x1: [1080, 1080], landscape_16x9: [1920, 1080] }
const video = (id: string, over: Record<string, unknown> = {}): Row => ({
  id, brokerage_id: T1, agent_id: AGENT1, contact_id: null, learning_module_id: null, title: "Spring market in Pace (sample)", video_type: "market_update",
  audience_type: "public", usage_intent: "organic", script_content: SCRIPT, approval_status: "pending_review", status: "draft", is_published: false,
  provider_metadata: { composition_id: "MarketUpdateReel", input_props: { captionScript: SCRIPT } }, video_metadata: {}, video_url: null, ...over,
})
const seed = () => ({
  brokerages: [{ id: T1, name: BRAND, primary_color: BRAND_COLOR, license_number: "BK000000", license_state: "FL", address: "100 Sample Pkwy", city: "Navarre", state: "FL", zip: "32566" }],
  agents: [{ id: AGENT1, user_id: USER1, brokerage_id: T1, is_active: true }],
  ai_video_projects: [video(V_BROAD), video(V_CONTACT, { contact_id: CONTACT1, title: "For Morgan: your market (sample)" })],
  on_camera_releases: [],
  remotion_composition_renders: [],
  contacts: [{ id: CONTACT1, brokerage_id: T1, agent_id: AGENT1, first_name: "Morgan", mailing_address: "88 Sample Point", mailing_city: "Navarre", mailing_state: "FL", mailing_zip: "32566", email_opt_out: false, sms_opt_out: false, direct_mail_opt_out: false }],
  contact_consent_events: [{ id: U(0x3c1), brokerage_id: T1, contact_id: CONTACT1, consented: true, channels: ["email", "sms"], purposes: ["requested_information"], consent_type: "email", created_at: "2026-11-20T12:00:00.000Z" }],
  generated_documents: [],
})

const xmlEsc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;")

async function main() {
  const React = await import("react")
  const { renderToStaticMarkup } = await import("react-dom/server")
  G.__QVS.React = React
  G.React = React
  const h = React.createElement
  const load = (p: string) => import(pathToFileURL(join(ROOT, p)).href)
  const sharp = (await import("sharp")).default

  try {
    const IA = await load("app/components/shared/internal-ai-assistant.tsx")
    const probe = renderToStaticMarkup(h(IA.InternalAIAssistant, { role: "agent", userId: "u-fake" }))
    if (!/aria-label="Open AI Assistant"/.test(probe)) throw new Error("no launcher in markup")
  } catch (e) { G.__QVS.stubAssistant = true; console.log(`  · the assistant did not server-render (${String((e as Error).message).slice(0, 120)}) — the stand-in launcher is used`) }

  const { AppShell } = await load("app/components/layout/app-shell.tsx")
  const SC = await load("app/dashboard/marketing/video-staging/staging-client.tsx")
  const VS = await load("lib/video/video-staging.ts")
  const SPEECH = await load("lib/did/speech-route.ts")
  const CRYPTO = await load("lib/security/secret-crypto.ts")
  const AP = await load("lib/documents/artifact-producer.ts")
  const APDF = await load("lib/documents/artifact-pdf.ts")
  const SDU = await load("lib/storage/signed-doc-url.ts")
  const SEALER = { seal: CRYPTO.encryptSecret, open: CRYPTO.decryptSecret, isSealed: CRYPTO.isEncrypted }

  // ── the studio, through the real doors ────────────────────────────────────────────────────────────────────────────────
  const grant = async (svc: any, req: any) => {
    const d = await SPEECH.checkTwinGrant(svc, req)
    return d.allowed ? { allowed: true, voice: d.voice, likeness: d.likeness, presentation: { mayPresentAsAgent: d.presentation.mayPresentAsAgent, disclosure: d.presentation.disclosure } } : { allowed: false, tenantMessage: d.tenantMessage }
  }
  const playback = makeSimulatedPlaybackFetch()
  const deps = { now: NOW, grant, presenterMedia: async () => ({ actorId: null, voiceId: null }), fetchImpl: playback, sealer: SEALER, origin: ORIGIN }
  const m = memSupabase(seed() as any); G.__QVS.mem = m
  const studioNew = await VS.openVideoStudio(m, { brokerageId: T1, videoId: V_BROAD }, deps)
  if (!studioNew?.ok) throw new Error(`openVideoStudio refused: ${JSON.stringify(studioNew)}`)
  const contactStudio = await VS.openVideoStudio(m, { brokerageId: T1, videoId: V_CONTACT }, deps)
  const cut = { presenter: { mode: "ai_stock", faceId: studioNew.presenter.faceId, voiceId: studioNew.presenter.voiceId }, hook: "Homes in Pace are selling faster", captionEdits: { "1": "spring? Here is your market." }, thumbnailSeconds: { vertical_9x16: 0.5 } }
  const saved = await VS.saveVideoStudioCut(m, { brokerageId: T1, videoId: V_BROAD, userId: USER1, expectedRevision: 0, cut }, deps)
  const queued = await VS.requestStudioFormatRenders(m, { brokerageId: T1, videoId: V_BROAD, userId: USER1 }, deps)
  console.log(`  · studio: presenter ${studioNew.presenter.mode} · score ${studioNew.plan.score.passed}/${studioNew.plan.score.total} · saved ${JSON.stringify(saved?.ok)} rev ${saved?.revision} · queued ${queued?.ok ? queued.queued.length : JSON.stringify(queued)}`)
  // The SIMULATED render worker: three frames finish with a playable file and a thumbnail; the square's stored file is missing.
  const thumbs: Record<string, Buffer> = {}
  for (const r of (m.tables.remotion_composition_renders ?? []) as Row[]) {
    const p = r.input_props.placement as string
    const [w, hgt] = RATIO_SIZE[p]
    Object.assign(r, { render_status: "succeeded", output_url: `https://cdn.example.test/frames/${p}.mp4`, thumbnail_url: `https://cdn.example.test/frames/${p}.png` })
    if (p === "square_1x1") { playback.serve(r.output_url, { status: 404, type: "text/plain", bytes: Buffer.from("") }); continue }
    playback.serve(r.output_url, { status: 200, type: "video/mp4", bytes: simulatedMp4({ video: [w, hgt], durationMs: 24_000 }) })
    const tw = 360, th = Math.round((360 * hgt) / w)
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${tw}" height="${th}"><rect width="${tw}" height="${th}" fill="#0b1f33"/><rect width="${tw}" height="6" fill="${BRAND_COLOR}"/>`
      + `<text x="20" y="${Math.round(th * 0.2)}" font-family="DejaVu Sans, sans-serif" font-size="26" font-weight="700" fill="#ffffff">Homes in Pace are</text>`
      + `<text x="20" y="${Math.round(th * 0.2) + 32}" font-family="DejaVu Sans, sans-serif" font-size="26" font-weight="700" fill="#ffffff">selling faster</text>`
      + `<text x="20" y="${th - 18}" font-family="DejaVu Sans, sans-serif" font-size="13" fill="#e5e7eb">SIMULATED thumbnail · ${xmlEsc(p.replace("_", " "))}</text></svg>`
    thumbs[`${p}.png`] = await sharp(Buffer.from(svg)).png().toBuffer()
  }
  const studioRendered = await VS.openVideoStudio(m, { brokerageId: T1, videoId: V_BROAD }, deps)
  if (!studioRendered?.ok) throw new Error("the rendered studio did not open")
  console.log(`  · frames: ${studioRendered.renders.map((r: any) => `${r.placement}=${r.state}`).join(", ")}`)

  // ── Z17: the artifact's preview card and its variants, through the real producer ─────────────────────────────────────
  const uploads: Array<{ bucket: string; path: string; bytes: Uint8Array }> = []
  const host = async (_svc: any, bucket: string, path: string, bytes: Uint8Array) => { uploads.push({ bucket, path, bytes }); return SDU.toDocumentRef(bucket, path) }
  const made = await AP.produceArtifact({
    brokerageId: T1, kind: "book_edition", title: "The Calm Buyer's Guide (sample)", source: { table: "book_projects", id: BOOK }, privacyClass: "public_marketing", principalUserId: USER1, principalAgentId: AGENT1, preparedBy: USER1,
    purpose: "guide", audience: "buyers", rights: { sources: [] },
    render: () => APDF.renderBookPdf({ title: "The Calm Buyer's Guide (sample)", brand: { brokerageName: BRAND, agentName: "Dana Sample" }, pageSize: "letter", edition: { version: 1, dateLabel: "December 2026", copyrightYear: 2026 }, disclaimers: ["General information only."], attributions: [], chapters: [{ heading: "Getting ready", body: "Start with what the home needs to do for you, then the budget that fits it." }] }),
  }, { client: m, now: NOW, host })
  if (!made?.ok) throw new Error(`produceArtifact refused: ${JSON.stringify(made)}`)
  const png = uploads.find((u) => /\.preview\.png$/.test(u.path))
  if (!png) throw new Error("no preview card was stored")
  writeFileSync(join(OUT, "z17-preview-card.png"), png.bytes)
  await AP.approveArtifact({ brokerageId: T1, documentId: made.documentId, approverUserId: USER1, approverUserType: "agent", expectSha256: made.record.sha256 }, { client: m, now: NOW, authorize: async () => ({ ok: true, basis: "principal", grant: null }), promote: async () => ({ promoted: false, note: "SIMULATED" }) })
  const vr = await AP.artifactChannelVariantsFor(m, { brokerageId: T1, documentId: made.documentId, contactId: CONTACT1, origin: ORIGIN, sealer: SEALER, purpose: "book", now: NOW })
  if (!vr?.ok) throw new Error(`variants refused: ${JSON.stringify(vr)}`)
  const doorDeps = { db: m, sealer: SEALER, now: () => NOW, actor: async () => ({ ok: false, reason: "unauthenticated" }), rules: {} as any,
    sign: async (bucket: string, path: string, ttl: number) => ({ ok: true, url: `https://storage.example.test/${bucket}/${path}?token=SIMULATED`, ttlSeconds: ttl }) }

  // ── markup ─────────────────────────────────────────────────────────────────────────────────────────────────────────────
  const staged = (id: string, title: string, over: Record<string, unknown> = {}) => ({ id, title, videoType: "market_update", stage: "rights_branding_checked", blockers: [], channels: ["youtube", "instagram", "landing_page"], approverUserIds: [], approvalStatus: "pending_review", onCamera: { required: false, subjects: [] }, composition: "MarketUpdateReel", ...over })
  const VIDEOS = [
    staged(V_BROAD, "Spring market in Pace (sample)"),
    staged(V_STREET, "Neighbors on Main Street (sample)", { videoType: "testimonial", stage: "playable", composition: "TestimonialReel", blockers: ["A person on camera has no release on this video yet."], onCamera: { required: true, subjects: [] }, channels: [] }),
  ]
  const release = { text: "Sample release text (fake).", version: "2026-12-v1" }
  const list = (videos: unknown[] = VIDEOS) => h(SC.VideoStagingClient, { videos, userId: USER1, release })
  const noop = () => {}
  /** The studio opened inside the first video's card — where the client's open state places it (line 549). */
  const withStudio = (studio: any, title: string, videos: unknown[] = VIDEOS) => {
    const page = renderToStaticMarkup(list(videos))
    const panel = renderToStaticMarkup(h(SC.VideoStudioPanel, { studio, pending: false, onSave: noop, onRender: noop, onClose: noop }))
    const at = page.indexOf(xmlEsc(title))
    const row = page.indexOf('<div class="flex flex-wrap gap-2">', at)
    if (at < 0 || row < 0) throw new Error("the card's button row was not found")
    const end = page.indexOf("</div>", row)
    const buttons = page.slice(row, end).replace(/<button[^>]*>Open in Video Studio<\/button>/, "")
    return page.slice(0, row) + panel + buttons + page.slice(end)
  }
  const shell = (inner: string) => {
    G.__QVS.pathname = "/dashboard/marketing/video-staging"
    G.__QVS.badge = { pending_approvals: 0, nav_scope: { kind: "own" } }
    G.__QVS.auth = { user: { id: USER1, email: "dana.sample@example.test" }, userContext: { id: USER1, userId: USER1, email: "dana.sample@example.test", firstName: "Dana", lastName: "Sample", roles: ["agent"], brokerageId: T1 }, isLoading: false, loading: false, role: "agent", error: null, userPersona: null, async signIn() {}, async signOut() {} }
    return renderToStaticMarkup(h(AppShell, null, h("div", { "data-qv-slot": "" })))
      .replace('<div data-qv-slot=""></div>', inner)
  }
  const variantsHtml = `<div class="mx-auto max-w-[40rem] space-y-4 p-4">
    <h1 class="font-display text-2xl font-semibold text-foreground">The same approved file, by channel</h1>
    <p class="text-sm text-muted-foreground">Every variant carries the ONE approved file (version ${made.record.version}, ${made.record.page_count} pages). The preview image and the link both open through the document door with the recipient's own grant. SIMULATED — nothing is sent.</p>
    ${vr.variants.map((v: any) => `<section class="rounded-xl border border-border bg-card p-4 text-card-foreground" aria-label="${xmlEsc(v.channel)} variant">
      <p class="text-xs font-medium uppercase tracking-wide text-muted-foreground">${xmlEsc(v.channel.replace("_", " "))}${v.send ? "" : " · held"}</p>
      ${v.subject ? `<p class="mt-1 text-sm font-semibold text-foreground">${xmlEsc(v.subject)}</p>` : ""}
      ${v.thumbnail ? `<img src="${xmlEsc(v.thumbnail)}" alt="Preview of ${xmlEsc(made.record.title)}" class="mt-3 w-full rounded border border-border" />` : ""}
      <p class="mt-3 whitespace-pre-line break-words [overflow-wrap:anywhere] text-sm text-foreground">${xmlEsc(v.text)}</p>
      ${v.refused ? `<p class="mt-2 text-sm text-destructive">${xmlEsc(v.refused)}</p>` : ""}
      ${v.link ? `<a href="${xmlEsc(v.link)}" class="mt-3 inline-flex min-h-9 items-center rounded-md border border-border px-3 text-sm font-medium text-foreground">Open the full document</a>` : ""}
    </section>`).join("\n")}
  </div>`

  const pages: Record<string, { title: string; html: string }> = {
    "studio-new": { title: "Video Studio — a broadcast video opened, AI stock presenter, nothing rendered yet", html: shell(withStudio(studioNew, "Spring market in Pace (sample)")) },
    "studio-rendered": { title: "Video Studio — saved cut, four frames rendered (three play, one file missing) — SIMULATED frames", html: shell(withStudio(studioRendered, "Spring market in Pace (sample)")) },
    "studio-contact": { title: "Video Studio — a video addressed to a contact with no twin: refused before anything renders", html: shell(withStudio(contactStudio, "For Morgan: your market (sample)", [staged(V_CONTACT, "For Morgan: your market (sample)", { channels: ["email"] }), ...VIDEOS.slice(1)])) },
    "staging-list": { title: "Video staging — the list with Open in Video Studio", html: shell(renderToStaticMarkup(list())) },
    "z17-variants": { title: "Z17 — the approved file's channel variants with the preview image", html: variantsHtml },
  }
  const classes = new Set<string>()
  for (const p of Object.values(pages)) for (const mm of p.html.matchAll(/class="([^"]*)"/g)) for (const c of mm[1].split(/\s+/)) if (c) classes.add(c)
  const tw = await import("@tailwindcss/node")
  const cssPath = join(ROOT, "app/globals.css")
  const compiler = await (tw as any).compile(readFileSync(cssPath, "utf8"), { base: dirname(cssPath), onDependency: () => {} })
  writeFileSync(join(OUT, "qv.css"), compiler.build([...classes]))
  const hasFonts = !!FONTS && ["geist.woff2", "newsreader-normal.woff2", "newsreader-italic.woff2"].every((f) => existsSync(join(FONTS, f)))
  const fontCss = hasFonts
    ? `<style>@font-face{font-family:"Geist";src:url(/__f/geist.woff2) format("woff2");font-weight:100 900}@font-face{font-family:"Newsreader";src:url(/__f/newsreader-normal.woff2) format("woff2");font-weight:200 800;font-style:normal}@font-face{font-family:"Newsreader";src:url(/__f/newsreader-italic.woff2) format("woff2");font-weight:200 800;font-style:italic}:root{--font-geist-sans:"Geist";--font-newsreader:"Newsreader"}</style>`
    : ""
  for (const [key, p] of Object.entries(pages)) {
    const badge = `<div style="padding:2px 12px;background:#fff;border-bottom:1px dashed #999;font:600 11px/1.6 system-ui,sans-serif;color:#333">${LABEL} · ${xmlEsc(p.title)}</div>`
    writeFileSync(join(OUT, `${key}.html`), `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${xmlEsc(p.title)} — ${LABEL}</title><link rel="stylesheet" href="/__z/qv.css">${fontCss}</head><body class="font-sans antialiased bg-background text-foreground">${badge}${p.html}</body></html>`)
  }
  console.log(`  · rendered ${Object.keys(pages).length} pages, ${classes.size} classes, fonts ${hasFonts ? "loaded" : "fallback"}, assistant ${G.__QVS.stubAssistant ? "stand-in" : "real"} → ${OUT}`)

  // ── the browser ────────────────────────────────────────────────────────────────────────────────────────────────────────
  let doorAnswers = 0, doorFollowed = 0
  const serve = async (r: any) => {
    const u = new URL(r.request().url())
    if (u.pathname.startsWith("/__f/") && hasFonts) { const f = join(FONTS, u.pathname.slice(5)); return existsSync(f) ? r.fulfill({ status: 200, contentType: "font/woff2", body: readFileSync(f) }) : r.fulfill({ status: 404, body: "" }) }
    if (u.pathname.startsWith("/__z/")) { const f = join(OUT, u.pathname.slice(5)); return existsSync(f) ? r.fulfill({ status: 200, contentType: f.endsWith(".css") ? "text/css" : "text/html", body: readFileSync(f) }) : r.fulfill({ status: 404, body: "" }) }
    if (u.hostname === "cdn.example.test" && thumbs[basename(u.pathname)]) return r.fulfill({ status: 200, contentType: "image/png", body: thumbs[basename(u.pathname)] })
    // The variant's preview link → the REAL document door (the recipient's grant, no session) → the stored bytes it signed for.
    // Chromium does not follow a redirect a route handler fulfils, so the handler follows the door's 302 itself: the bytes
    // served are exactly the stored object at the location the door signed (counted in INDEX.tsv as door answers).
    const stored = (loc: URL) => { const path = decodeURIComponent(loc.pathname.split("/").slice(2).join("/")); return { path, up: uploads.find((x) => x.path === path) } }
    if (u.origin === ORIGIN && u.pathname === "/api/documents/open") {
      const ans = await SDU.openDocumentReference(doorDeps, u.searchParams.get("ref"), u.searchParams.get("g"))
      doorAnswers++
      if (process.env.W159QV_DEBUG) console.log(`  · door ${ans?.status} → ${ans?.location ?? JSON.stringify(ans).slice(0, 200)}`)
      if (!(ans?.status === 302 && ans.location)) return r.fulfill({ status: ans?.status ?? 500, body: "" })
      const loc = new URL(ans.location)
      const { path, up } = loc.hostname === "storage.example.test" ? stored(loc) : { path: "", up: undefined }
      if (up) doorFollowed++
      return up ? r.fulfill({ status: 200, contentType: /\.png$/.test(path) ? "image/png" : "application/pdf", body: Buffer.from(up.bytes) }) : r.fulfill({ status: 404, body: "" })
    }
    return r.fulfill({ status: 404, body: "" })
  }
  const PAGE_ORIGIN = "http://ux.wave159qv.test"
  const { chromium } = await import("playwright")
  const browser = await chromium.launch({ headless: true })
  const rows: string[] = []
  const shoot = async (key: string, w: number, scope: string) => {
    const vh = w < 500 ? 844 : 900
    const ctx = await browser.newContext({ viewport: { width: w, height: vh }, deviceScaleFactor: 1, isMobile: w < 500, hasTouch: w < 500 })
    const page = await ctx.newPage()
    await page.route("**/*", serve)
    // tsx names the arrow functions inside page.evaluate with a `__name` helper the page does not have.
    await page.addInitScript("window.__name = (f) => f")
    await page.goto(`${PAGE_ORIGIN}/__z/${key}.html`)
    await page.evaluate(() => (document as any).fonts?.ready)
    await page.waitForLoadState("networkidle").catch(() => {})
    const facts = await page.evaluate((sel: string) => {
      const root = (document.querySelector(sel) ?? document.body) as HTMLElement
      const named = (el: Element) => {
        if (el.getAttribute("aria-label") || el.getAttribute("aria-labelledby")) return true
        const id = el.getAttribute("id"); if (id && document.querySelector(`label[for="${CSS.escape(id)}"]`)) return true
        if (el.closest("label")) return true
        return (el.textContent ?? "").trim().length > 0 && el.tagName === "BUTTON"
      }
      const controls = [...root.querySelectorAll("input, select, button, a[href]")] as HTMLElement[]
      const unnamed = controls.filter((c) => (c.tagName === "A" ? !(c.textContent ?? "").trim() && !c.getAttribute("aria-label") : !named(c)))
      const small = controls.filter((c) => { const r = c.getBoundingClientRect(); return r.height > 0 && r.height < 36 && !(c as HTMLInputElement).type?.match(/radio|checkbox/) })
      const imgs = [...root.querySelectorAll("img")] as HTMLImageElement[]
      const broken = imgs.filter((i) => !i.complete || i.naturalWidth === 0)
      const frames = [...root.querySelectorAll('[role="img"][aria-label*="frame preview"]')].map((f) => { const r = f.getBoundingClientRect(); return `${(r.width / r.height).toFixed(3)}` })
      return `controls=${controls.length} unnamed=${unnamed.length}${unnamed.length ? `[${unnamed.slice(0, 3).map((u) => u.outerHTML.slice(0, 80)).join(" | ")}]` : ""} under36px=${small.length}${small.length ? `[${small.slice(0, 4).map((s) => `${s.tagName.toLowerCase()}:${(s.textContent ?? "").trim().slice(0, 24)}`).join(", ")}]` : ""} images=${imgs.length} notLoaded=${broken.length} frameRatios=${frames.join("/")}`
    }, scope)
    const sh = await page.evaluate(() => (document.scrollingElement as HTMLElement).scrollHeight)
    await page.addStyleTag({ content: ".h-screen{height:auto!important;min-height:100vh}.flex-col.overflow-hidden,main.overflow-auto{overflow:visible!important;min-width:0}div.w-64{align-self:flex-start;height:100vh;overflow:hidden}.lg\\:hidden.fixed{position:static!important;min-width:0;width:100%}" })
    const full = await page.evaluate(() => (document.scrollingElement as HTMLElement).scrollHeight)
    const file = `${key}-${w}.png`
    const opts = { path: join(OUT, file), fullPage: full <= 14000, ...(full > 14000 ? { clip: { x: 0, y: 0, width: w, height: 14000 } } : {}) }
    // A tall full-page capture is sometimes refused once by the compositor on a loaded box; one retry, then the error stands.
    await page.screenshot(opts).catch(async () => { await page.waitForTimeout(750); await page.screenshot(opts) })
    const sw = await page.evaluate(() => (document.scrollingElement as HTMLElement).scrollWidth)
    rows.push(`${key}\t${w}\t${file}\tscrollWidth=${sw}${sw > w ? " (SIDEWAYS SCROLL)" : ""}\theight=${full} (viewport-scroll ${sh})\t${facts}`)
    await ctx.close()
  }
  try {
    const STUDIO = "section[aria-labelledby$='-title']"
    for (const w of [1440, 768, 390]) await shoot("studio-new", w, STUDIO)
    for (const w of [1440, 1024, 390]) await shoot("studio-rendered", w, STUDIO)
    await shoot("studio-contact", 1440, STUDIO)
    for (const w of [1440, 390]) await shoot("staging-list", w, "main")
    await shoot("z17-variants", 768, "body")
  } finally { await browser.close() }
  rows.push(`z17-preview-card\t1200\tz17-preview-card.png\tthe stored PNG's own bytes (${png.bytes.length} bytes) · record ${made.record.detail?.thumbnail?.width}×${made.record.detail?.thumbnail?.height} source ${made.record.detail?.thumbnail?.source} · door answers in the browser: ${doorAnswers}, each a 302 to the stored PNG it signed for: ${doorFollowed}`)
  writeFileSync(join(OUT, "INDEX.tsv"), rows.join("\n") + "\n")
  console.log(rows.join("\n"))
  console.log(`WAVE159_QV_SCREENS shots=${rows.length} dir=${OUT}`)
}
main().catch((e) => { console.error(e); process.exit(1) })
