#!/usr/bin/env tsx
/**
 * scripts/wave159-vt-guard.ts (npm run test:wave159-vt) — WAVE 159 · ROUND QZ · LANE VT.
 *
 * WHAT IT PROVES, by driving the product's own modules (never a copy of them). Every NEGATIVE is red at the round's base
 * tree and green on the branch; every POSITIVE CONTROL holds on both.
 *   VT1 EVERY TWIN KIND CONSENTS FIRST (owner: "a twin needs the provider's spoken consent first").
 *       · lib/did/contract.ts consentRequiredFor — the create door's rule — is true for a PHOTO source too.
 *       · lib/video/media-variant-contract.ts twinPresenterReadiness — the ONE readiness rule every use asks — refuses a
 *         finished, approved, voice-consented twin whose on-camera consent is missing, absent or unreadable.
 *       · the Twin Studio wizard sends every kind to the consent step and hands the source to the provider only AFTER it
 *         (no submit from the look step), with the kind that was uploaded; listMyTwins reads the consent through the one
 *         reader (findVerifiedConsent). CONTROL: the finder flags the base's photo-skips-consent shape.
 *   VT2 THE AI STOCK PRESENTER (owner: "most videos will be done using ai with stock faces and voices or twin avatar").
 *       · the planner carries presenter "ai_stock" for an avatar host (the twin stays the default).
 *       · the ONE stock rule picks a licensed public D-ID presenter and a catalog voice, broadcast only, disclosed as AI.
 *       · THE RENDER WORKER (app/api/cron/director-reel-render) is DRIVEN with a staged stock row: the capability router is
 *         asked for "video" BEFORE the provider is called, the provider gets the stock face and voice, the agent's twin is
 *         never resolved; a router answer of "upload" fails the row and calls nothing; a stock row addressed to one contact
 *         fails and never falls back to the twin. The network is stubbed: globalThis.fetch counts every call (0 expected).
 *       · the Describe-a-video card renders the "AI presenter on camera" choice.
 *   VT3 ONE TWILIO CREDENTIAL FORM.
 *       · connectPhoneAction refuses "twilio" and names the survivor; nothing is written. CONTROL: telnyx still connects.
 *       · the /settings/phone form offers no Twilio option; an older Twilio row stays visible and removable.
 *       · getTwilioByoStatusAction returns the last four of the SID — never the SID, never the token — and the survivor
 *         card renders only the last four.
 *
 * Red at base:  W159VT_ROOT=<the round-QZ base tree> NODE_OPTIONS=--max-old-space-size=3072 npx tsx scripts/wave159-vt-guard.ts
 * Run:          NODE_OPTIONS=--max-old-space-size=3072 npx tsx scripts/wave159-vt-guard.ts
 * Last lines:   N passed, M failed · WAVE159_VT_PASS | WAVE159_VT_FAIL · BLIND SPOTS
 * No database, no provider, no network: every provider and the service client are stubbed in-process.
 */
import { registerHooks } from "node:module"
import { readFileSync, existsSync, statSync } from "node:fs"
import { pathToFileURL } from "node:url"
import { join } from "node:path"
import { stripComments, blankStrings } from "./strip-comments"

const ROOT = process.env.W159VT_ROOT || process.cwd()
const AT_BASE = ROOT !== process.cwd()
let passed = 0, failed = 0
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; console.log(`  ✓ ${name}`) }
  else { failed++; console.log(`  ✗ ${name}${detail === undefined ? "" : ` — ${String(typeof detail === "string" ? detail : JSON.stringify(detail)).slice(0, 500)}`}`) }
}
const section = (s: string) => console.log(`\n═══ ${s} ═══`)
const raw = (f: string) => { const p = join(ROOT, f); return existsSync(p) ? readFileSync(p, "utf8") : "" }
/** comments stripped, string contents kept — for scans of literals. */
const code = (f: string) => stripComments(raw(f))
/** comments AND string contents blanked — for scans that look for code tokens only. */
const tokens = (f: string) => blankStrings(stripComments(raw(f)))

// ── THE NETWORK IS STUBBED. Any call is counted and refused; the guard asserts the count is 0. ───────────────────────────────
const G = globalThis as any
G.__VT = { React: null as any, fetches: 0, log: [] as string[], route: "did", tables: {} as Record<string, any[]>, writes: [] as any[], renderArgs: null as any }
G.fetch = async (url: unknown) => { G.__VT.fetches++; G.__VT.log.push(`fetch ${String(url).slice(0, 80)}`); throw new Error("network is stubbed in wave159-vt-guard") }
const S = "globalThis.__VT"

// The ONE in-process service client: tables in memory, every write recorded. Filters are .eq() only (what these paths use).
const FAKE_SVC = `
export function createServiceClient() { return { from(t) { return qb(t) } } }
function qb(table) {
  const st = ${S}; const q = { op: "select", filters: [], payload: null, single: false }
  const api = {
    select() { return api }, eq(k, v) { q.filters.push([k, v]); return api }, in() { return api }, or() { return api },
    order() { return api }, limit() { return api }, is() { return api },
    // .like: the photo gate's platform-wide face-owner read (lib/did/avatar-consent-gate.ts faceOwnersOf, lane MD2e) narrows by
    // the url's path; ignored here (a superset — the gate's own match is exact), as .in / .or are.
    like() { return api },
    update(p) { q.op = "update"; q.payload = p; return api }, insert(p) { q.op = "insert"; q.payload = p; return api },
    maybeSingle() { q.single = true; return api }, single() { q.single = true; return api },
    then(res, rej) { return Promise.resolve(run()).then(res, rej) },
  }
  function run() {
    const rows = (st.tables[table] = st.tables[table] || [])
    const hit = rows.filter((r) => q.filters.every(([k, v]) => r[k] === v))
    if (q.op === "insert") { st.writes.push({ table, op: "insert", row: q.payload }); rows.push({ ...q.payload }); return { data: null, error: null } }
    if (q.op === "update") { st.writes.push({ table, op: "update", patch: q.payload, filters: q.filters }); for (const r of hit) Object.assign(r, q.payload); return { data: q.single ? (hit[0] || null) : hit, error: null } }
    return { data: q.single ? (hit[0] || null) : hit, error: null }
  }
  return api
}`

// ── seams: modules load from ROOT; Next-only specifiers, the providers and the service client are stubbed ─────────────────
const realUrl = (p: string) => pathToFileURL(join(ROOT, p)).href
const dataUrl = (c: string) => `data:text/javascript,${encodeURIComponent(c)}`
const BY_SPEC: Record<string, string> = {
  "server-only": "export {}",
  "next/cache": "export function revalidatePath(){}; export function revalidateTag(){}; export function unstable_noStore(){}; export function unstable_cache(f){ return f }",
  "next/headers": "export async function headers(){ return new Map() }; export async function cookies(){ return { get(){}, getAll(){ return [] }, set(){}, delete(){} } }",
  "next/server": "export const NextResponse = { json: (body, init) => ({ body, status: (init && init.status) || 200 }) }",
  "next/link": `export default function Link(p) { const R = ${S}.React; const { href, children, prefetch, replace, scroll, shallow, passHref, legacyBehavior, ...rest } = p; return R.createElement('a', { ...rest, href: String(href) }, children) }`,
  "next/navigation": "export const usePathname = () => '/dashboard/videos/create'; export const useRouter = () => ({ push() {}, replace() {}, refresh() {}, prefetch() {}, back() {} }); export const useSearchParams = () => new URLSearchParams(); export function redirect(){ throw new Error('redirect') }; export function notFound(){ throw new Error('notFound') }",
  "@/lib/supabase/service": FAKE_SVC,
  // the render worker's seams
  "@/lib/kernel/write-sentinel": "export async function sentinelWrite(_svc, q) { return await q }",
  "@/lib/cron-auth": "export function verifyCronAuth() { return null }",
  "@/lib/kernel/cron-logging": "export async function decideCronRun() { return { held: false, decision: 'run' } }",
  "@/lib/video/video-pipeline-reaper": "export async function sweepStuckVideoRenders() { return { error: null } }",
  "@/lib/kernel/agent-identity-resolver": "export async function resolveAgentRecordToUserId() { return 'u-agent-1' }",
  "@/lib/video/presenter-media": `export async function resolveAgentPresenterMedia() { ${S}.log.push('twin_presenter'); return { actorId: 'twin_actor_of_the_agent', avatarImageUrl: null, voiceId: 'agent_clone_voice', expression: undefined, canRender: true } }`,
  "@/lib/video/module-voice": `export async function resolveVideoVoiceId(a) { return a.presenterVoiceId }`,
  "@/lib/video/video-director": "export function sentimentForSituation() { return 'neutral' }",
  // THE ROUTER (the kernel's sessionless door) and THE PROVIDER — both stubbed; each call is logged in order.
  "@/lib/kernel/tenant-config-reads": `export async function resolveTenantProvider(p) { ${S}.log.push('route:' + p.providerType); return { providerKey: ${S}.route, config: {}, scope: 'system_default' } }`,
  "@/lib/did": `export async function generateVideo(input) { ${S}.log.push('render'); ${S}.renderArgs = input; return { status: 'processing', videoId: 'tlk_stub_1', engine: 'expressives' } }`,
  // the phone actions' seams
  "@/lib/identity": "export async function getAgentContext() { return { isAuthenticated: true, brokerageId: 'brk-1', userId: 'u-agent-1', userType: 'agent' } }",
  "@/lib/connections/scope": "export function writeScopeFor(a) { return { ownerType: a.agentUserId ? 'agent' : 'brokerage', ownerId: a.agentUserId || a.brokerageId } }",
  // FIXTURE MOVED (wave 160 lane LV-COMMS): the phone door's imports now reach a module that names this export.
  "@/lib/security/secret-crypto": "export const SPONSOR_OFFER_LINK_PURPOSE = 'sponsor_offer'; export function encryptSecret() { return 'enc:v1:sealed' }; export function decryptSecret(s) { return s }; export function isEncrypted(s) { return String(s).startsWith('enc:v1:') }; export function decryptSecretFields(r) { return r }; export function signPurposeToken() { return null }; export function verifyPurposeToken() { return null }",
  "@/lib/kernel/action-ledger": "export async function ledgerSessionAction(_spec, fn) { return await fn() }",
  "@/lib/platform/acting-context": "export async function resolveActingContext() { return { ok: true, brokerageId: 'brk-1', userType: 'broker_owner', actorUserId: 'u-owner-1' } }; export const resolveWriteContext = resolveActingContext",
  // The REAL module (its pure telephone-owner helpers answer getTwilioByoStatusAction's row pick, wave 159 QZ lane TW), with its
  // two database/provider readers overridden: a local export wins over the star re-export.
  "@/lib/voice/twilio-tenancy": `export * from ${JSON.stringify(realUrl("lib/voice/twilio-tenancy.ts"))}; export async function loadVoiceUsage() { return {} }; export async function resolveTenantTwilioCreds() { return null }`,
}
/** Server actions a COMPONENT imports are stubbed (nothing is called while rendering) — except the ones this guard drives. */
const REAL_ACTIONS = new Set(["app/actions/phone-connect.ts", "app/actions/voice-tenancy.ts"])
function actionStub(file: string | URL): string {
  const names = new Set<string>()
  for (const m of readFileSync(file, "utf8").matchAll(/export\s+(?:async\s+)?(?:function|const|let)\s+([A-Za-z0-9_$]+)/g)) names.add(m[1])
  return [...names].map((n) => `export const ${n} = async () => ({ ok: false, success: false, error: "guard stub" })`).join("\n") || "export {}"
}
function aliasPath(rel: string): string | null {
  for (const c of [rel, `${rel}.ts`, `${rel}.tsx`, `${rel}/index.ts`, `${rel}/index.tsx`]) { const p = join(ROOT, c); if (existsSync(p) && !statSync(p).isDirectory()) return p }
  return null
}
const alias = (spec: string): string => {
  const a = spec.startsWith("@/components/") ? (aliasPath(`app/components/${spec.slice(13)}`) ?? aliasPath(`components/${spec.slice(13)}`)) : aliasPath(spec.slice(2))
  return a ? pathToFileURL(a).href : realUrl(spec.slice(2))
}
registerHooks({
  resolve(spec: string, ctx: any, next: any) {
    if (BY_SPEC[spec] !== undefined) return { url: dataUrl(BY_SPEC[spec]), shortCircuit: true }
    const r = next(spec.startsWith("@/") ? alias(spec) : spec, ctx)
    if ((ctx?.parentURL ?? "").startsWith("data:")) return r
    const path = String(r.url ?? "").split("?")[0]
    if (path.startsWith(realUrl("app/actions/")) && /\.tsx?$/.test(path) && ![...REAL_ACTIONS].some((a) => path === realUrl(a))) {
      return { url: dataUrl(actionStub(new URL(path))), shortCircuit: true }
    }
    return r
  },
})
const load = async (p: string): Promise<any> => { if (!existsSync(join(ROOT, p))) return { __err: `${p} absent` }; try { return await import(realUrl(p)) } catch (e) { return { __err: String((e as Error)?.message ?? e).slice(0, 300) } } }
const fn = (m: any, n: string) => (m && typeof m[n] === "function" ? m[n] : null)
const absent = (what: string) => (AT_BASE ? `ABSENT AT BASE (${what})` : `${what} did not load`)
const visible = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/&#x27;|&#39;/g, "'").replace(/&quot;/g, '"').replace(/\s+/g, " ").trim()
const settle = async <T,>(f: () => Promise<T>): Promise<{ value?: T; threw?: string }> => { try { return { value: await f() } } catch (e) { return { threw: String((e as Error)?.message ?? e).slice(0, 300) } } }

/** THE WIZARD FINDER — does the look step hand a source to the provider itself (skipping consent), or does any kind
 *  bypass the consent step? Reads comment-stripped source (string contents kept: the step names are literals). */
function wizardSkipsConsent(src: string): { lookSubmits: boolean; kindGatedConsent: boolean; consentStepAlways: boolean; handsOffKind: boolean } {
  const look = src.slice(src.indexOf("function LookStep("), src.indexOf("function PersonalityStep("))
  return {
    lookSubmits: look.length === 0 || /postCreateAvatar\(|submitPhoto\(/.test(look),
    kindGatedConsent: /kind === "video" \? "consent"/.test(src) || /showConsent \?/.test(src),
    consentStepAlways: /\{ key: "consent", label: "Consent" \}/.test(src) && /setSourceUrl\(url\)[\s\S]{0,160}setStep\("consent"\)/.test(src),
    // a literal kind as a VALUE (`source_type: "video",`) — not the type annotation `source_type: "photo" | "video"`.
    handsOffKind: (src.match(/source_type: sourceKind/g) ?? []).length === 2 && !/source_type: "(?:video|photo)"\s*[,})]/.test(src),
  }
}

async function main() {
  console.log(`wave159-vt-guard — root ${ROOT}${AT_BASE ? " (BASE)" : ""}`)
  const React = await import("react")
  const { renderToStaticMarkup } = await import("react-dom/server")
  G.__VT.React = React
  ;(globalThis as any).React ??= React
  const h = React.createElement
  const render = (el: any): string => { try { return renderToStaticMarkup(el) } catch (e) { return `THREW ${String((e as Error)?.message ?? e).slice(0, 300)}` } }

  // ═══ VT1 ═══════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("VT1 · every twin kind records consent before it is usable — one readiness rule")
  {
    const C = await load("lib/did/contract.ts")
    const req = fn(C, "consentRequiredFor")
    check("VT1 NEGATIVE (RED AT BASE) — the create door's rule asks consent of a PHOTO twin too (consentRequiredFor('photo') === true)",
      !!req && req("photo") === true, req ? { photo: req("photo") } : absent("consentRequiredFor"))
    check("VT1 POSITIVE CONTROL — a VIDEO twin still needs it", !!req && req("video") === true)

    const MV = await load("lib/video/media-variant-contract.ts")
    const ready = fn(MV, "twinPresenterReadiness")
    const r = (t: any) => (ready ? ready(t) : null)
    const made = { status: "ready", approvalStatus: "approved", voiceConsent: "live" }
    const noFace = r([{ ...made, faceConsent: "missing" }])
    const unset = r([{ ...made }])
    check("VT1 NEGATIVE (RED AT BASE) — a finished, approved, voice-consented twin WITHOUT its on-camera consent is NOT ready, and says to record it",
      noFace?.ready === false && /on-camera consent/.test(noFace?.reason ?? ""), ready ? noFace : absent("twinPresenterReadiness"))
    check("VT1 NEGATIVE (RED AT BASE) — a twin whose on-camera consent was never read is NOT ready (absent is not verified — fail closed)",
      unset?.ready === false, unset)
    const unk = r([{ ...made, faceConsent: "unknown" }])
    check("VT1 NEGATIVE — an on-camera consent that could not be checked keeps the twin off, and says it could not be checked",
      unk?.ready === false && /could not be checked/.test(unk?.reason ?? ""), unk)
    check("VT1 POSITIVE CONTROL — a finished, approved twin with BOTH consents on file is ready",
      r([{ status: "processing", approvalStatus: "pending" }, { ...made, faceConsent: "verified" }])?.ready === true)
    check("VT1 POSITIVE CONTROL — the voice half still refuses on its own (face verified, voice consent missing → not ready)",
      r([{ ...made, voiceConsent: "missing", faceConsent: "verified" }])?.ready === false)

    const wiz = code("app/dashboard/settings/twin-studio/components/twin-wizard.tsx")
    const w = wizardSkipsConsent(wiz)
    check("VT1 NEGATIVE (RED AT BASE) — the wizard's look step hands NOTHING to the provider: every kind goes to the consent step first, and the stepper always shows it",
      wiz.length > 0 && !w.lookSubmits && !w.kindGatedConsent && w.consentStepAlways, w)
    check("VT1 NEGATIVE (RED AT BASE) — after consent the wizard hands off the kind that was uploaded (source_type: sourceKind, in both the verified and the skip path)",
      w.handsOffKind, { sourceKind: (wiz.match(/source_type: sourceKind/g) ?? []).length, literalKind: /source_type: "(?:video|photo)"\s*[,})]/.test(wiz) })
    const specimen = 'function LookStep() { async function handleFile() { if (kind === "video") { onComplete(draft.twinId, "video", upload.url); return }\n const r = await postCreateAvatar({ source_type: "photo" }) }\n return null }\nfunction Steps({ showConsent }) { const all = [...(showConsent ? [{ key: "consent" }] : [])] }\nfunction PersonalityStep() {}'
    const sw = wizardSkipsConsent(stripComments(specimen))
    check("VT1 POSITIVE CONTROL — the finder flags the base's shape (a photo submitted from the look step, consent only for video)",
      sw.lookSubmits && sw.kindGatedConsent && !sw.consentStepAlways, sw)

    const ts = tokens("app/actions/twin-studio.ts")
    check("VT1 NEGATIVE (RED AT BASE) — listMyTwins sets every twin's faceConsent through the ONE consent reader (findVerifiedConsent), so the readiness rule sees it",
      /findVerifiedConsent\(\s*supabase\s*,/.test(ts) && /t\.faceConsent\s*=\s*face/.test(ts) && /\.catch\(\(\)\s*=>/.test(ts.slice(ts.indexOf("findVerifiedConsent"), ts.indexOf("findVerifiedConsent") + 400)),
      { reader: /findVerifiedConsent\(/.test(ts) })
    check("VT1 POSITIVE CONTROL — no second readiness rule: the describe door still asks twinPresenterReadiness over listMyTwins",
      /twinPresenterReadiness\(\s*mine\.error\s*\?\s*null\s*:\s*mine\.twins\s*\)/.test(tokens("app/actions/custom-video.ts")))
  }

  // ═══ VT2 ═══════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("VT2 · the AI stock presenter: planner → capability router → provider (network stubbed)")
  {
    const A = await load("lib/video/custom-video-archetypes.ts")
    const PV = await load("lib/video/public-video.ts")
    const plan = fn(A, "planCustomVideo"), hostsOf = fn(A, "archetypeHosts")
    const publicTypes: readonly string[] = PV.PUBLIC_MARKETING_VIDEO_TYPES ?? []
    const assets = { avatarClip: true, brollClips: 0, propertyPhotos: 0, screenshots: 0, statCards: 0, clientFootage: 0, chartData: false }
    const brief = (archetypeHint: string, extra: Record<string, unknown>) => ({ audience: "first-time buyers", goal: "Explain closing costs in three steps", host: "avatar", assets, archetypeHint, content: {}, ...extra })
    // The archetype the card would use for a stock presenter: one that serves the avatar host AND plans a broadcast type.
    let pick: { archetype: string; res: any } | null = null
    for (const a of (A.CUSTOM_VIDEO_ARCHETYPES ?? []) as string[]) {
      if (!hostsOf || !hostsOf(a).includes("avatar")) continue
      const res = plan ? plan(brief(a, { presenter: "ai_stock" })) : null
      if (res?.ok && publicTypes.includes(res.plan.videoType)) { pick = { archetype: a, res }; break }
    }
    check("VT2 POSITIVE CONTROL — an avatar-host, broadcast-type archetype exists and plans (on both trees)", !!pick, pick ? pick.archetype : "none")
    check("VT2 NEGATIVE (RED AT BASE) — the planner carries WHO is on camera: presenter \"ai_stock\" for an avatar host asked for it",
      pick?.res.plan.presenter === "ai_stock", pick ? { presenter: pick.res.plan.presenter } : null)
    const twinDefault = pick && plan ? plan(brief(pick.archetype, {})) : null
    // the first voiceover-capable archetype whose needs the brief meets (some need photos — those are skipped, not faked)
    let vo: any = null
    for (const a of ((A.CUSTOM_VIDEO_ARCHETYPES ?? []) as string[]).filter((x) => hostsOf?.(x).includes("voiceover"))) {
      vo = plan ? plan({ ...brief(a, { presenter: "ai_stock" }), host: "voiceover" }) : null
      if (vo?.ok) break
    }
    check("VT2 NEGATIVE — the twin stays the default on camera; a voiceover plan carries no presenter (even if one is sent)",
      twinDefault?.ok && twinDefault.plan.presenter === "twin" && vo?.ok === true && vo.plan.presenter === null,
      { twinDefault: twinDefault?.ok ? twinDefault.plan.presenter : twinDefault, voiceover: vo?.ok ? vo.plan.presenter : vo })
    const bogus = pick && plan ? plan(brief(pick.archetype, { presenter: "street_talk" })) : null
    check("VT2 NEGATIVE — a presenter outside the vocabulary is refused by the planner (street talk is not a described video's host)",
      bogus?.ok === false && /presenter must be/.test(bogus.reason ?? ""), bogus)

    const MV = await load("lib/video/media-variant-contract.ts")
    const AO = await load("lib/video/assistant-options.ts")
    const stockFor = fn(MV, "stockPresenterFor"), routeClip = fn(MV, "routePresenterClip")
    const catalog = { faces: AO.ASSISTANT_EXPRESSIVE_AVATARS ?? [], voices: AO.ASSISTANT_VOICE_OPTIONS ?? [] }
    const st = stockFor ? stockFor(catalog, { broadcast: true }) : null
    check("VT2 NEGATIVE (RED AT BASE) — the ONE stock rule picks a licensed PUBLIC D-ID expressive presenter and a catalog voice, disclosed as AI",
      st?.ready === true && /^public_[^@]+@avt_/.test(st.faceId) && catalog.voices.some((v: any) => v.voiceId === st.voiceId) && st.disclosure === MV.STUDIO_AI_PRESENTER_DISCLOSURE,
      stockFor ? st : absent("stockPresenterFor"))
    const one = stockFor ? stockFor(catalog, { broadcast: false }) : null
    check("VT2 NEGATIVE — a video for ONE person is never stock-presented (broadcast only)", one?.ready === false && /broadcast/.test(one?.reason ?? ""), one)
    check("VT2 NEGATIVE — an empty catalog is refused, never an invented face", stockFor?.({ faces: [], voices: catalog.voices }, { broadcast: true })?.ready === false)

    // routePresenterClip with stubs — the order of the calls is the law.
    if (routeClip) {
      const order: string[] = []
      const ok = await routeClip({ route: async (c: string) => { order.push(`route:${c}`); return "did" }, render: async (p: string) => { order.push(`render:${p}`); return "clip" } })
      check("VT2 NEGATIVE (RED AT BASE) — routePresenterClip asks the ROUTER for the \"video\" capability, then calls the provider it named",
        ok.ok === true && ok.result === "clip" && order.join(",") === "route:video,render:did", { ok, order })
      const o2: string[] = []
      const up = await routeClip({ route: async () => { o2.push("route"); return "upload" }, render: async () => { o2.push("render"); return "clip" } })
      check("VT2 NEGATIVE — a router answer of \"upload\" is refused with its reason and the provider is never called", up.ok === false && !o2.includes("render") && /upload/.test(up.reason), { up, o2 })
      const o3: string[] = []
      const down = await routeClip({ route: async () => { throw new Error("registry unreadable") }, render: async () => { o3.push("render"); return "clip" } })
      check("VT2 NEGATIVE — a router that cannot answer refuses (fail closed); the provider is never called", down.ok === false && o3.length === 0, down)
    } else {
      check("VT2 NEGATIVE (RED AT BASE) — routePresenterClip asks the ROUTER for the \"video\" capability, then calls the provider it named", false, absent("routePresenterClip"))
    }

    // THE RENDER WORKER, DRIVEN. One staged row per scenario; the service client, router and provider are in-process stubs.
    const W = await load("app/api/cron/director-reel-render/route.ts")
    const GET = fn(W, "GET")
    const stage = (vm: Record<string, unknown>, contactId: string | null = null) => {
      G.__VT.tables = { ai_video_projects: [{ id: "vp-1", status: "queued", brokerage_id: "brk-1", agent_id: "ag-1", contact_id: contactId, script_content: "Three steps to understand closing costs.",
        provider_metadata: { composition_id: "AgentTalkingHeadReel", input_props: {} }, video_metadata: { director_key: "k-1", needs_avatar: true, ...vm } }] }
      G.__VT.writes = []; G.__VT.log = []; G.__VT.renderArgs = null
    }
    const drive = async () => settle(() => GET(new Request("http://guard.local/api/cron/director-reel-render")))
    const rowNow = () => G.__VT.tables.ai_video_projects?.[0] ?? {}
    if (!GET) check("VT2 the render worker loads", false, W.__err)

    stage({ presenter: { mode: "ai_stock" } })
    const s1 = await drive()
    const L1 = [...G.__VT.log]
    const args = G.__VT.renderArgs
    check("VT2 NEGATIVE (RED AT BASE) — WORKER, stock row: the capability router is asked for \"video\" BEFORE the provider is called",
      L1.indexOf("route:video") >= 0 && L1.indexOf("render") > L1.indexOf("route:video"), { log: L1, result: s1.value ?? s1.threw })
    check("VT2 NEGATIVE (RED AT BASE) — WORKER, stock row: the provider gets the licensed stock face and a catalog voice — the agent's twin is never resolved",
      !!args && /^public_[^@]+@avt_/.test(args.actorId ?? "") && catalog.voices.some((v: any) => v.voiceId === args.voiceId) && !L1.includes("twin_presenter"),
      { actorId: args?.actorId, voiceId: args?.voiceId, twinResolved: L1.includes("twin_presenter") })
    check("VT2 POSITIVE — WORKER, stock row: the D-ID job is stamped on the row (the existing hand-off, unchanged)",
      rowNow().provider_job_id === "tlk_stub_1" && (s1.value as any)?.body?.result === "did_submitted", { row: rowNow().status, result: (s1.value as any)?.body })

    stage({ presenter: { mode: "ai_stock" } }); G.__VT.route = "upload"
    const s2 = await drive(); G.__VT.route = "did"
    check("VT2 NEGATIVE (RED AT BASE) — WORKER: when the router answers \"upload\" the row FAILS with the reason and the provider is never called",
      !G.__VT.log.includes("render") && rowNow().status === "failed" && /upload/.test(rowNow().error_message ?? ""), { log: G.__VT.log, row: rowNow().status, result: (s2.value as any)?.body ?? s2.threw })

    stage({ presenter: { mode: "ai_stock" } }, "contact-1")
    const s3 = await drive()
    check("VT2 NEGATIVE (RED AT BASE) — WORKER: a stock row addressed to ONE contact fails with the reason; it never falls back to the agent's twin",
      !G.__VT.log.includes("render") && !G.__VT.log.includes("twin_presenter") && rowNow().status === "failed" && /stock presenter/i.test(rowNow().error_message ?? ""),
      { log: G.__VT.log, row: rowNow().status, result: (s3.value as any)?.body ?? s3.threw })

    stage({})
    const s4 = await drive()
    check("VT2 POSITIVE CONTROL — WORKER, a twin row (no presenter stamped): the agent's twin is resolved and rendered, exactly as before",
      G.__VT.log.includes("twin_presenter") && G.__VT.renderArgs?.actorId === "twin_actor_of_the_agent" && (s4.value as any)?.body?.result === "did_submitted",
      { log: G.__VT.log, result: (s4.value as any)?.body ?? s4.threw })
    check("VT2 POSITIVE CONTROL — no network: every provider ran as an in-process stub (globalThis.fetch called 0 times)", G.__VT.fetches === 0, G.__VT.fetches)

    // The commission stamps it, the door checks it.
    const dir = tokens("lib/video/video-director.ts")
    check("VT2 NEGATIVE (RED AT BASE) — the commission stamps WHO is on camera on the staged row (video_metadata.presenter, from the plan)",
      /needs_avatar:\s*requiresAvatar,\s*\.\.\.stagedPresenterOf\(situation\)/.test(dir) && /function stagedPresenterOf\([\s\S]{0,300}customPlanOf\(situation\)\?\.presenter/.test(dir))
    const cv = tokens("app/actions/custom-video.ts")
    check("VT2 NEGATIVE (RED AT BASE) — the describe door checks the stock presenter by the ONE stock rule and refuses a non-broadcast plan before anything is staged",
      /stockPresenterFor\(/.test(cv) && /stockBroadcastRefusal\(/.test(cv) && cv.indexOf("stockBroadcastRefusal(pre.plan)") > 0 && cv.indexOf("stockBroadcastRefusal(pre.plan)") < cv.indexOf("commissionCustomVideo(b.brief"))

    const Card = await load("app/dashboard/videos/create/describe-video-card.tsx")
    const html = Card.DescribeVideoCard ? render(h(Card.DescribeVideoCard)) : `THREW ${Card.__err}`
    const text = visible(html)
    check("VT2 NEGATIVE (RED AT BASE) — RENDERED: the Describe-a-video card offers \"AI presenter on camera\" (a stock face and voice, labeled as AI)",
      /AI presenter on camera/.test(text) && /value="ai_stock"/.test(html) && /labeled as AI/.test(code("app/dashboard/videos/create/describe-video-card.tsx")), text.slice(0, 300))
    check("VT2 POSITIVE CONTROL — RENDERED: the card still offers the twin and the stock voiceover", /Your twin on camera/.test(text) && /AI stock voice over pictures/.test(text), html.slice(0, 200))
  }

  // ═══ VT3 ═══════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("VT3 · one Twilio credential form — the one the phone path reads; credentials never echoed")
  {
    const PC = await load("app/actions/phone-connect.ts")
    const connect = fn(PC, "connectPhoneAction")
    // FIXTURE MOVED (wave 160 lane LV-COMMS): the phone door reads the signed-in seat, so the roster holds it.
    G.__VT.tables = { users: [{ id: "u-agent-1", brokerage_id: "brk-1", user_type: "agent", status: "active", deleted_at: null }] }; G.__VT.writes = []
    const tw = connect ? await settle(() => connect({ platform: "twilio", accountSid: "AC" + "1".repeat(32), authToken: "t".repeat(32), fromNumber: "+15550001111" })) : { threw: absent("connectPhoneAction") }
    const twWrites = G.__VT.writes.filter((x: any) => x.table === "platform_credentials").length
    check("VT3 NEGATIVE (RED AT BASE) — connectPhoneAction REFUSES Twilio, names where Twilio connects, and writes nothing",
      (tw.value as any)?.ok === false && /Bring your own Twilio/.test((tw.value as any)?.error ?? "") && twWrites === 0, { result: tw.value ?? tw.threw, writes: twWrites })
    G.__VT.tables = { users: [{ id: "u-agent-1", brokerage_id: "brk-1", user_type: "agent", status: "active", deleted_at: null }] }; G.__VT.writes = []
    const tx = connect ? await settle(() => connect({ platform: "telnyx", accountSid: "KEY-telnyx", authToken: "t".repeat(32), fromNumber: "+15550002222" })) : { threw: "absent" }
    const txRow = G.__VT.writes.find((x: any) => x.table === "platform_credentials")?.row
    check("VT3 POSITIVE CONTROL — Telnyx still connects through the same door (one sealed row, platform telnyx)",
      (tx.value as any)?.ok === true && txRow?.platform === "telnyx" && txRow?.api_key === "enc:v1:sealed", { result: tx.value ?? tx.threw })

    // PhoneConnectForm moved, unchanged, into the one phone-connection card module (wave 159 QZ lane TW).
    const Form = await load("app/dashboard/admin/phone-settings/twilio-byo-card.tsx")
    const formHtml = Form.PhoneConnectForm ? render(h(Form.PhoneConnectForm, { connected: [] })) : `THREW ${Form.__err}`
    check("VT3 NEGATIVE (RED AT BASE) — RENDERED: the /settings/phone form offers NO Twilio option, and says where Twilio connects",
      !/<option[^>]*value="twilio"/.test(formHtml) && /Twilio connects in one place/.test(visible(formHtml)), formHtml.slice(0, 300))
    check("VT3 POSITIVE CONTROL — RENDERED: Telnyx and Bandwidth are still offered", /<option[^>]*value="telnyx"/.test(formHtml) && /<option[^>]*value="bandwidth"/.test(formHtml))
    const legacy = Form.PhoneConnectForm ? visible(render(h(Form.PhoneConnectForm, { connected: [{ platform: "twilio", fromNumber: "+15550003333" }] }))) : ""
    check("VT3 NEGATIVE (RED AT BASE) — RENDERED: an older Twilio row saved here stays visible and can be disconnected (never re-entered)",
      /older Twilio connection/.test(legacy) && /Disconnect Twilio/.test(legacy), legacy.slice(0, 300))

    const FULL = "AC" + "9".repeat(28) + "4321"
    const VT = await load("app/actions/voice-tenancy.ts")
    const status = fn(VT, "getTwilioByoStatusAction")
    G.__VT.tables = { platform_credentials: [{ brokerage_id: "brk-1", platform: "twilio_byo", account_id: FULL, access_token: "enc:v1:sealed", is_active: true }] }
    const st = status ? await settle(() => status()) : { threw: absent("getTwilioByoStatusAction") }
    const out = JSON.stringify(st.value ?? st.threw)
    check("VT3 NEGATIVE (RED AT BASE) — getTwilioByoStatusAction returns only the LAST FOUR of the SID (never the SID, never the token)",
      (st.value as any)?.ok === true && (st.value as any)?.configured === true && (st.value as any)?.accountSidLast4 === "4321" && !out.includes(FULL) && !out.includes("9".repeat(8)) && !/enc:v1/.test(out),
      out.replace(/AC9+/g, "AC…"))
    const ByoCard = await load("app/dashboard/admin/phone-settings/twilio-byo-card.tsx")
    const cardHtml = ByoCard.TwilioByoCard ? render(h(ByoCard.TwilioByoCard, { initialConfigured: true, initialSidLast4: "4321", initialAccountSid: FULL })) : `THREW ${ByoCard.__err}`
    const cardText = visible(cardHtml)
    check("VT3 NEGATIVE (RED AT BASE) — RENDERED: the survivor card shows that credentials are saved and the SID's last four — the full SID is not on the page",
      !cardHtml.includes(FULL) && /4321/.test(cardText) && /saved/i.test(cardText), cardText.replace(/AC9+/g, "AC…").slice(0, 300))
    const pg = code("app/dashboard/admin/phone-settings/page.tsx")
    check("VT3 NEGATIVE (RED AT BASE) — the admin page hands the card the last four, never the SID",
      /initialSidLast4=\{byoRes\?\.ok \? byoRes\.accountSidLast4 : null\}/.test(pg) && !/initialAccountSid=/.test(pg))
    const pcTok = tokens("app/actions/phone-connect.ts")
    check("VT3 POSITIVE CONTROL — the survivor is the row the phone path reads: resolveTenantTwilioCreds reads platform 'twilio_byo' (unchanged)",
      /r\.platform === "twilio_byo"/.test(code("lib/voice/twilio-tenancy.ts")) && /export async function resolveTenantTwilioCreds/.test(code("lib/voice/twilio-tenancy.ts")))
    check("VT3 POSITIVE CONTROL — the action file keeps only async exports (a \"use server\" file: every export is an endpoint)",
      !/export\s+(?:const|let|function)\s/.test(pcTok.replace(/export\s+async\s+function/g, "")))
  }

  // ── VT1b · the SIDE DOORS (integration, round QZ). The wizard and the create door now need consent for a photo twin, but
  // the render paths (Director reels, render-from-approval, the ISA email avatar, every video-identity reactor) hand D-ID the
  // agent's STORED photo url through lib/did/avatar-consent-gate.ts, which let every photo through. A generated or stock
  // headshot (lib/kernel/assistant-starter.ts — the AI assistant's face, no agent) must still render. DRIVEN: the gate itself.
  {
    section("VT1b — the render-path consent gate asks for consent on the agent's OWN photo, not a stock face (driven)")
    const gateMod = await load("lib/did/avatar-consent-gate.ts")
    type Gate = (svc: unknown, agentId: string | null, url: string | null, opts?: { agentsOwnFace?: boolean; speakerNamed?: boolean }) => Promise<{ ok: boolean }>
    const gate = fn(gateMod, "requireConsentForVideoAvatarSource") as Gate | null
    check("VT1b POSITIVE CONTROL — the gate module loads and exports its door", !!gate, gateMod?.__err)
    if (gate) {
      const STORED = "https://x.supabase.co/storage/v1/object/public/avatars/agent-1/face.jpg"
      const STOCK = "https://x.supabase.co/storage/v1/object/public/assistant/generated-headshot.png"
      const VIDEO = "https://x.supabase.co/storage/v1/object/public/avatars/agent-1/clip.mp4"
      const world = (o: { verified: boolean; facesFail?: boolean }) => ({
        from: (table: string) => {
          const q: Record<string, unknown> = {}
          // .is / .not / .order / .limit: the consent read since lane MD2c (lib/did/consent.ts readOnCameraConsent — the standing
          // consent is `.is("revoked_at", null).maybeSingle()`, then a withdrawn one is looked for). The stub's rows are unchanged.
          q.select = () => q; q.eq = () => q; q.is = () => q; q.not = () => q; q.order = () => q; q.limit = () => q
          q.maybeSingle = async () => ({ data: table === "agent_did_consents" && o.verified ? { id: "c1", did_consent_id: "d1", consent_text: "t", status: "verified", verified_at: null, language: "en", source_url: null } : null, error: null })
          q.then = (res: (v: unknown) => unknown, rej?: (e: unknown) => unknown) => {
            if (o.facesFail) return Promise.resolve({ data: null, error: { message: "read failed" } }).then(res, rej)
            const data = table === "agent_voice_profiles" ? [{ did_photo_url: `${STORED}?token=signed` }] : table === "agent_avatar_assets" ? [] : []
            return Promise.resolve({ data, error: null }).then(res, rej)
          }
          return q
        },
      })
      const no = world({ verified: false }), yes = world({ verified: true })
      check("VT1b NEGATIVE (RED AT BASE) — the agent's STORED photo with no verified consent is refused at the one door (lib/did generateVideo)",
        (await gate(no, "agent-1", STORED, { speakerNamed: true })).ok === false)
      check("VT1b NEGATIVE (RED AT BASE) — a photo the caller read from the agent's own face records (dispatch, render-from-approval) is refused without consent",
        (await gate(no, "agent-1", STOCK, { agentsOwnFace: true })).ok === false)
      check("VT1b NEGATIVE (RED AT BASE) — a speaking agent named but not resolvable: a photo is refused (whose face it is cannot be told)",
        (await gate(no, null, STORED, { speakerNamed: true })).ok === false)
      check("VT1b NEGATIVE (RED AT BASE) — the agent's faces cannot be read: a photo is refused (fail closed)",
        (await gate(world({ verified: false, facesFail: true }), "agent-1", STOCK, { speakerNamed: true })).ok === false)
      check("VT1b POSITIVE CONTROL — a generated/stock headshot that is NOT the agent's face renders with no consent of theirs (the assistant's intro)",
        (await gate(no, "agent-1", STOCK, { speakerNamed: true })).ok === true)
      check("VT1b POSITIVE CONTROL — no agent at all (lib/kernel/assistant-starter.ts, agentUserId null): the generated face renders",
        (await gate(no, null, STOCK)).ok === true)
      check("VT1b POSITIVE CONTROL — a VIDEO source with no consent is refused (unchanged)", (await gate(no, "agent-1", VIDEO)).ok === false)
      check("VT1b POSITIVE CONTROL — the agent's stored photo WITH verified consent passes", (await gate(yes, "agent-1", STORED, { speakerNamed: true })).ok === true)
      check("VT1b POSITIVE CONTROL — no source url (an actor id / a stock presenter) is not this gate's question", (await gate(no, "agent-1", null)).ok === true)
    }
  }

  console.log(`\n${passed} passed, ${failed} failed`)
  console.log(failed === 0 ? "WAVE159_VT_PASS" : "WAVE159_VT_FAIL")
  console.log(`BLIND SPOTS:
  · VT1: the create door (app/api/did/create-avatar) is NOT driven — its CONSENT GATE is byte-pinned by
    scripts/face-render-seam-simulator.ts and was not edited; it changes only through consentRequiredFor, which is driven here.
    listMyTwins and the wizard are read as source (comments stripped), with a positive control; a browser walk of the wizard
    is the capture harness's job. A raw agent_voice_profiles.did_photo_url still renders a PHOTO face without the passcode
    (lib/did/avatar-consent-gate.ts gates video-shaped sources only) — recorded as OWNER in the lane report, not changed.
  · VT2: the worker is driven with its router and provider stubbed in-process; generateVideo's own gates (likeness and voice
    ownership, the paid door) are other guards' (wave156-s, did-integration). The commission's stamp and the door's broadcast
    refusal are read as source; createDescribedVideoAction is not driven (it needs a session). The Video Studio's own default
    presenter (lib/video/video-staging.ts resolveStudioPresenters) does not read the stamped presenter — recorded, not changed.
  · VT3: the live count of older platform_credentials rows with platform 'twilio' (still read by the outbound-text first
    tier until disconnected) is UNRESOLVED — no live database was read.`)
  process.exit(failed === 0 ? 0 : 1)
}

void main().catch((e) => { console.log(`CRASH ${String((e as Error)?.stack ?? e).slice(0, 800)}`); console.log(`\n${passed} passed, ${failed + 1} failed`); console.log("WAVE159_VT_FAIL"); process.exit(1) })
