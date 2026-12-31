#!/usr/bin/env tsx
/**
 * scripts/wave159-e1-guard.ts — wave 159, lane 159E1. WEBSITE ACKNOWLEDGMENT, COOKIE CHOICES, GPC, RETENTION, PHONE ON EVERY
 * FORM, AND HOW SURE A QR SCAN IS ABOUT WHO SCANNED — driven on the in-memory client.
 *
 * Owner (2026-12-04): "leave ip address and cookies for tracking and add the disclosures and website acknowledgement." and
 * "phone should be collected on all forms."
 *
 *   T46  tracking KEPT with granular choices: the wording store's drafts (held), the ONE pure decision (notice default · GPC ·
 *        opt-in region · a stored choice), the banner wired into the root layout with Vercel Analytics gated behind it, the
 *        widget's visit tracker honoring the choice, and the retention rule DRIVEN (identifiers cleared after the window,
 *        legacy rows counted not touched, consent evidence never swept, a refusal fails closed). Downstream (the integrator's
 *        cross-lane items from lane 159L): an opt-out of sale / sharing — a fulfilled request, or GPC at the form (driven through
 *        the listing door) — stops ad-audience uploads for contacts AND leads; the pasted pixel's `_vip` id expires (its own lines
 *        executed); both chat widgets say an automated assistant answers.
 *   T47  anonymous stays anonymous: the REAL scan door (GET app/api/qr/scan) — a generic code scanned from the same network and
 *        browser as a known contact stays anonymous; a personal grant under GPC or a marketing-off choice stays anonymous; a
 *        1:1 mailing's addressee is not attached when recognition is off (the response is still counted).
 *   T48  phone on every form, never a consent: the dynamic form renderers append an optional phone field (rendered), the
 *        platform forms carry one and their action validates it (driven), the census over every capture surface, and the
 *        listing door driven with a phone and only the service box → no promotional text or call is permitted.
 *   T52  cloned voice — operator and recipient permissions are separate: the voice owner's consent never lets an AI call reach a
 *        recipient whose own consent does not name an artificial voice (the ONE TCPA gate, driven). Already true at base (158J);
 *        re-proved here because the brief owns acceptance 52.
 *   T55  (the brief's numbering — the directive's #55 is "lawful local topic creation"; QR identity confidence is closest to its
 *        #54 "source rights") — a scan's identity confidence comes only from what the business put in the person's hands.
 *   G159-14 (RESUME 2026-12-07, owner's form rules; canaries 55 / 56 / 57) — a phone number is never consent: text, call and e-mail
 *        marketing are separate, unticked, optional boxes (rendered; a planted pre-checked box is caught; census of every capture
 *        surface), and the ticked box is stored as its own row with wording version, time, source and the number it covers (the
 *        listing door, driven). The legacy contacts.tcpa_consent flag authorizes nothing by itself (the ONE TCPA gate, driven:
 *        refused without a record or privacy acceptance, passed with one, refused for another number). A cookie "Accept all" is not
 *        phone permission; a STOP binds another record of the same number; a promotional block inside a transactional e-mail is
 *        bound by the unsubscribe; the controller is named (brokerage on its forms, VIPAgents.ai on its own); the banner's
 *        categories are the notice draft's.
 *
 * RED AT BASE: W159E1_ROOT=<base tree> runs the same checks against the pre-wave tree.
 * Run: W159E1_ROOT=<tree> NODE_OPTIONS=--max-old-space-size=3072 npx tsx scripts/wave159-e1-guard.ts
 */
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs"
import { join } from "node:path"
import { pathToFileURL } from "node:url"
import { registerHooks } from "node:module"
import { randomBytes, randomUUID } from "node:crypto"
import { runInNewContext } from "node:vm"
import { stripComments } from "./strip-comments"
import { memSupabase, type MemClient, type Row } from "./in-memory-supabase"

const ROOT = process.env.W159E1_ROOT || process.cwd()
let passed = 0, failed = 0
const fails: string[] = []
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; console.log(`  ✓ ${name}`) } else { failed++; fails.push(name); console.log(`  ✗ ${name}${detail !== undefined ? `\n      ${JSON.stringify(detail)?.slice(0, 600)}` : ""}`) }
}
const section = (s: string) => console.log(`\n═══ ${s} ═══`)
const raw = (f: string) => { const p = join(ROOT, f); return existsSync(p) ? readFileSync(p, "utf8") : "" }
const code = (f: string) => stripComments(raw(f))

// Dates: the run's own clock for "now"; the retention rule is judged against the PRODUCT's effective-day constant plus offsets
// (never a calendar fixture against the real clock).
const DAY = 86_400_000
const NOW = Date.now()
const id = () => randomUUID()
const B1 = id(), B2 = id(), B3 = id()
const C_ANN = id(), L_LEE = id()
const BRAND = "Harbor Realty"
const PHONE = "+13055550123"
const ORIGIN = "https://app.test"
const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1"
process.env.NEXT_PUBLIC_APP_URL = ORIGIN
// A throwaway proof key for the grant sealer (lib/security/secret-crypto.ts) — generated here, never printed, never real.
process.env.SECRETS_ENCRYPTION_KEY = randomBytes(32).toString("hex")

// ── seams (installed BEFORE any product module loads) ───────────────────────────────────────────────────────────────────────
const G = globalThis as any
G.__E1 = { mem: null as MemClient | null, emitted: [] as any[], ingest: [] as any[], track: [] as any[], gpc: false, cookie: null as string | null }
const NAV = "export const useRouter = () => ({ push(){}, replace(){}, refresh(){}, back(){}, prefetch(){} }); export const usePathname = () => '/'; export const useSearchParams = () => new URLSearchParams(); export const useParams = () => ({}); export const redirect = (u) => { throw new Error('redirect ' + u) }; export const notFound = () => { throw new Error('notFound') }"
const BY_SPEC: Record<string, string> = {
  "server-only": "export {}",
  "next/cache": "export function revalidatePath(){}; export function revalidateTag(){}; export function unstable_noStore(){}; export function unstable_cache(f){ return f }",
  // A server action's request headers: Global Privacy Control is sent only while a check sets globalThis.__E1.gpc.
  // RESUME (G159-14): a check may also send the site's cookie-choice cookie (globalThis.__E1.cookie) — the "accept all" negative.
  "next/headers": "export async function headers(){ const m = new Map([['x-forwarded-for', '198.51.100.' + Math.floor(Math.random() * 250)]]); if (globalThis.__E1.gpc) m.set('sec-gpc', '1'); if (globalThis.__E1.cookie) m.set('cookie', globalThis.__E1.cookie); return m }; export async function cookies(){ const all = String(globalThis.__E1.cookie || '').split(';').map((p) => p.trim()).filter(Boolean).map((p) => ({ name: p.slice(0, p.indexOf('=')), value: decodeURIComponent(p.slice(p.indexOf('=') + 1)) })); return { get(n){ return all.find((c) => c.name === n) }, getAll(){ return all }, set(){}, delete(){} } }",
  "next/navigation": NAV,
  "next/navigation.js": NAV,
  "@/lib/supabase/service": "export function createServiceClient(){ return globalThis.__E1.mem }",
  "@/lib/supabase/server": "export async function createClient(){ return globalThis.__E1.mem }; export async function createServerClient(){ return globalThis.__E1.mem }",
  "@/lib/kernel/emit": "export const emitKernelEvent = async (e) => { globalThis.__E1.emitted.push(e); return { inserted: false, lifecycleEventId: null, fanOutOk: true, error: null } }; export const asWriteResult = () => ({ error: null })",
  "@/app/actions/lead-signal-ingest": "export const ingestDirectMailResponseSignalAction = async (x) => { globalThis.__E1.ingest.push(x); return { outcome: 'recorded' } }",
  "@/lib/lead-intelligence/track-behavior": "export async function trackBehavior(d){ globalThis.__E1.track.push(d); return { success: true } }",
  // The client forms import their server actions; rendering a form never calls one (the platform action itself is driven below
  // by FILE path, which these alias stubs do not intercept).
  "@/app/actions/lead-magnet-capture": "export const captureFormSubmissionAction = async () => ({ success: true, submissionId: 's' })",
  "@/app/actions/superadmin/platform-growth": "export const getPlatformMarketingConsent = async () => null; export const requestPlatformDemoAction = async () => ({ ok: true, id: 'x' }); export const capturePlatformProspectAction = async () => ({ ok: true, id: 'x' })",
  // No provider is ever called: contacts below carry a FRESH DNC verdict; if the scrub were reached these refuse (fail closed).
  "@/lib/external/batchdata-mcp": "export const checkDncStatus = async () => ({ ok: false, dnc: null, error: 'seam' }); export const checkTcpaStatus = async () => ({ ok: false, tcpaLitigator: null, error: 'seam' }); export const callBatchDataMcp = async () => ({ ok: false, error: 'seam' }); export const listBatchDataMcpTools = async () => []",
}
// Every SMS provider adapter is SIMULATED and COUNTED (G159-14 follow-up item 3: "nothing dialled or sent — providers SIMULATED
// and counted"). Reached by the alias spec AND by the messaging module's relative import (see the resolve hook below).
const SMS_ADAPTERS_STUB = [
  "const sends = () => (globalThis.__E1.smsSends ??= []);",
  "const sim = (p) => async (i) => { sends().push({ provider: p, to: i?.to ?? null }); return { success: false, error: 'SIMULATED — no SMS provider is called by this guard' } };",
  "export const sendViaTwilio = sim('twilio'); export const sendViaTelnyx = sim('telnyx'); export const sendViaBandwidth = sim('bandwidth');",
  "export async function listTwilioMessagesTo(){ return { ok: false, error: 'SIMULATED', messages: [] } }",
  "export const SMS_ADAPTERS = { twilio: sendViaTwilio, telnyx: sendViaTelnyx, bandwidth: sendViaBandwidth };",
  "export function isSupportedSMSProvider(n){ return n === 'twilio' || n === 'telnyx' || n === 'bandwidth' }",
].join("\n")
BY_SPEC["@/lib/providers/messaging/sms-adapters"] = SMS_ADAPTERS_STUB
// Follow-up 3 (warm transfer): the Twilio call-control adapter is SIMULATED — placeCall is COUNTED with the number it was asked to
// ring; every other call-control function refuses. No call is ever placed by this guard.
BY_SPEC["@/lib/providers/twilio/client"] = [
  "const no = async () => ({ ok: false, error: 'SIMULATED — no Twilio call-control request is made by this guard' });",
  "export const createSubaccount = no, updateIncomingPhoneNumber = no, searchAvailableLocalNumbers = no, searchAvailableTollFreeNumbers = no, purchaseIncomingPhoneNumber = no, releaseIncomingPhoneNumber = no, findIncomingPhoneNumber = no, checkPortability = no, createPortInRequest = no, fetchPortInRequest = no, uploadPortingUtilityBill = no, hangupCall = no, startCallRecording = no;",
  "export async function placeCall(creds, p){ (globalThis.__E1.calls ??= []).push({ to: p?.to ?? null, from: p?.from ?? null, url: p?.url ?? null, statusCallback: p?.statusCallback ?? null, account: creds?.accountSid ?? null }); return { ok: true, data: { sid: 'CA-simulated' } } }",
].join("\n")
// Follow-up 4 (bridge-call P0): the SESSION is a seam — a check sets globalThis.__E1.session (default: nobody signed in).
BY_SPEC["@/lib/identity/get-agent-context"] = [
  "const anon = { userId: null, agentId: null, brokerageId: null, teamId: null, userType: null, isAuthenticated: false, isImpersonating: false, impersonatorUserId: null, impersonationMode: null };",
  "export async function getAgentContext(){ return globalThis.__E1.session ?? anon }",
  "export async function requireSessionAgentId(){ const s = globalThis.__E1.session; return s?.agentId ? { ok: true, agentId: s.agentId } : { ok: false, error: 'no session agent' } }",
].join("\n")
// Follow-up 4: the connector gateway is the real module with ONE export replaced — callConnector is COUNTED and never reaches a
// network (the base tree's door rang the agent through it). A local export shadows the star re-export of the same name.
BY_SPEC["@/lib/agentic-os/connector-gateway"] = [
  `export * from ${JSON.stringify(pathToFileURL(join(ROOT, "lib/agentic-os/connector-gateway.ts")).href)};`,
  "export async function callConnector(r){ (globalThis.__E1.connector ??= []).push({ connector: r?.connector ?? null, path: r?.path ?? null, to: r?.body?.To ?? null }); return { ok: false, status: 0, data: null, error: 'SIMULATED — no connector request is made by this guard' } }",
].join("\n")
const dataUrl = (c: string) => `data:text/javascript,${encodeURIComponent(c)}`
function aliasPath(rel: string): string | null {
  // tsconfig.json paths: "@/components/*" → ./app/components/*, every other "@/*" → ./*
  const bases = rel.startsWith("components/") ? [`app/${rel}`, rel] : [rel]
  for (const b of bases) {
    for (const c of [b, `${b}.ts`, `${b}.tsx`, `${b}/index.ts`, `${b}/index.tsx`]) {
      const p = join(ROOT, c)
      if (existsSync(p) && !statSync(p).isDirectory()) return p
    }
  }
  return null
}
registerHooks({
  resolve(spec: string, ctx: any, next: any) {
    if (BY_SPEC[spec] !== undefined) return { url: dataUrl(BY_SPEC[spec]), shortCircuit: true }
    if (spec === "./sms-adapters" && String(ctx?.parentURL ?? "").includes("/lib/providers/messaging/")) return { url: dataUrl(SMS_ADAPTERS_STUB), shortCircuit: true }
    const aliased = spec.startsWith("@/") ? aliasPath(spec.slice(2)) : null
    // Handed on (not short-circuited) so tsx's own resolver still marks a .tsx file for its loader.
    return aliased ? next(pathToFileURL(aliased).href, ctx) : next(spec, ctx)
  },
})
const has = (p: string) => existsSync(join(ROOT, p))
const load = async (p: string): Promise<any> => { if (!has(p)) throw new Error(`${p} does not exist in ${ROOT}`); return import(pathToFileURL(join(ROOT, p)).href) }
const REAL = { warn: console.warn, error: console.error, log: console.log }
let quietDepth = 0
const quiet = async <T = any>(fn: () => Promise<T>): Promise<T> => {
  if (process.env.W159E1_DEBUG) return fn()
  if (quietDepth++ === 0) { console.warn = () => {}; console.error = () => {}; console.log = () => {} }
  try { return await fn() } finally { if (--quietDepth === 0) { console.warn = REAL.warn; console.error = REAL.error; console.log = REAL.log } }
}
async function drive<T = any>(fn: () => Promise<T>): Promise<{ r: T | undefined; threw: string | null }> {
  try { return { r: await quiet(fn), threw: null } } catch (e) { return { r: undefined, threw: (e as Error)?.message ?? String(e) } }
}
const tryLoad = async (p: string): Promise<any> => { try { return await quiet(() => load(p)) } catch (e) { return { __err: String((e as Error)?.message ?? e) } } }
// THE WALL CLOCK, PINNED FOR ONE DRIVEN CALL (integrator, 2026-12-08). A human "Send" passes the send gate, and the gate's
// quiet-hours rule (lib/communication/call-compliance.ts checkQuietHours, 8am to 9pm at the recipient) reads `new Date()`. The
// fixtures' numbers are +1305 (Florida), so a check run between 9pm and 8am Eastern was refused by quiet hours BEFORE the
// provider — red at night and green by day on identical code. The clock moves FORWARD to the next 17:00 UTC (noon in New
// York, 9am in Los Angeles) for the call only, so a consent record stamped at NOW stays in the past, and it is restored in
// `finally`. The assertion it serves is unchanged: the ask must reach the provider. Quiet hours keep their own driven tests.
const REAL_DATE = Date
const atDaytime = async <T>(fn: () => Promise<T> | T): Promise<Awaited<T>> => {
  const real = REAL_DATE.now()
  const noonEastern = new REAL_DATE(real)
  noonEastern.setUTCHours(17, 0, 0, 0)
  if (noonEastern.getTime() < real) noonEastern.setUTCDate(noonEastern.getUTCDate() + 1)
  const offset = noonEastern.getTime() - real
  class ShiftedDate extends REAL_DATE {
    constructor(...a: unknown[]) {
      if (a.length === 0) super(REAL_DATE.now() + offset)
      else if (a.length === 1) super(a[0] as string | number | Date)
      else super(...(a as [number, number, number?, number?, number?, number?, number?]))
    }
    static now(): number { return REAL_DATE.now() + offset }
  }
  globalThis.Date = ShiftedDate as DateConstructor
  try { return await fn() } finally { globalThis.Date = REAL_DATE }
}

/** The choice cookie, built by hand (so the base run, which has no serializer, still sends the same bytes). */
const choiceCookie = (ack: string, analytics: boolean, marketing: boolean, gpcSeen: boolean) =>
  `vip_privacy_choices=${encodeURIComponent(["v1", ack, analytics ? "a1" : "a0", marketing ? "m1" : "m0", gpcSeen ? "g1" : "g0", String(Math.floor(NOW / 1000))].join("|"))}`

function contactRow(cid: string, brokerageId: string, extra: Row = {}): Row {
  return {
    id: cid, contact_id: id(), brokerage_id: brokerageId, first_name: "Pat", last_name: "Buyer", email: `${cid.slice(0, 6)}@example.test`, phone: PHONE,
    tcpa_consent: true, tcpa_consent_date: new Date(NOW - 5 * DAY).toISOString(), dnc_status: false, dnc_verified_at: new Date(NOW - DAY).toISOString(),
    sms_opt_out: false, phone_status: "valid", phone_validated_at: new Date(NOW - DAY).toISOString(), email_opt_out: false, opt_out_channels: [], ...extra,
  }
}

async function renderHtml(mod: any, exportName: string, props: Record<string, unknown>): Promise<{ html: string; err: string | null }> {
  try {
    const React = (await import("react")).default
    const { renderToStaticMarkup } = await import("react-dom/server")
    const C = mod?.[exportName]
    if (typeof C !== "function") return { html: "", err: `${exportName} not exported (${mod?.__err ?? "absent"})` }
    return { html: await quiet(async () => renderToStaticMarkup(React.createElement(C, props))), err: null }
  } catch (e) { return { html: "", err: String((e as Error)?.message ?? e).slice(0, 300) } }
}

async function main() {
  console.log(`wave159-e1-guard — ROOT ${ROOT}`)
  const cc = await tryLoad("lib/kernel/compliance/consent-component.ts")
  const ackVersion: string = typeof cc.siteAcknowledgmentVersion === "function" ? cc.siteAcknowledgmentVersion() : "website-acknowledgment-2026-12-04.draft"

  // ═══ T46 · THE WORDING ═════════════════════════════════════════════════════════════════════════════════════════════════════
  section("T46  the website acknowledgment and cookie wording — ONE store, versioned drafts, HELD until approved")
  const KEYS = ["website_acknowledgment", "cookie_category_necessary", "cookie_category_functional", "cookie_category_analytics", "cookie_category_marketing", "tracking_retention_notice", "gpc_signal_honored", "phone_field_note", "ai_chat_assistant_disclosure",
    "controller_statement_tenant", "controller_statement_platform", "controller_statement_site", "c15_service_notice_next"]
  const store: any[] = Array.isArray(cc.CONSENT_WORDING_STORE) ? cc.CONSENT_WORDING_STORE : []
  const entries = KEYS.map((k) => store.filter((e) => e.key === k))
  check(`T46 POSITIVE the store holds each of the ${KEYS.length} site texts exactly once (${entries.filter((e) => e.length === 1).length} found)`, entries.every((e) => e.length === 1), KEYS.filter((_, i) => entries[i].length !== 1))
  const drafts = entries.map((e) => e[0]).filter(Boolean)
  check("T46 POSITIVE every site text is a versioned DRAFT (draft_requires_approval) in en-US / US, naming {brand}, with evidence and a question for counsel",
    drafts.length === KEYS.length && drafts.every((d) => d.status === "draft_requires_approval" && /\.draft$/.test(d.version) && d.locale === "en-US" && /^US/.test(d.jurisdiction) && String(d.template).includes("{brand}") && d.evidence?.length > 0 && d.counselQuestions?.length > 0))
  const activation = typeof cc.consentWordingActivation === "function" && drafts[0] ? cc.consentWordingActivation(drafts[0], [], (t: string) => t) : null
  check("T46 NEGATIVE the acknowledgment is never live without a recorded approval of its exact version (no approval row → held)", !!activation && activation.state === "held", activation)
  const ack = typeof cc.renderSiteWording === "function" ? cc.renderSiteWording("website_acknowledgment", { brandName: "This website" }) : null
  check("T46 POSITIVE the acknowledgment says IP address and cookies are used, that the visitor chooses, and that neither a cookie choice nor a phone number is marketing permission",
    !!ack && /IP address/.test(ack.text) && /cookies/.test(ack.text) && /you choose/i.test(ack.text) && /never permission to call or text you for marketing/.test(ack.text) && ack.held === true, ack)
  const ret = typeof cc.renderSiteWording === "function" ? cc.renderSiteWording("tracking_retention_notice", { brandName: "This website" }) : null
  const enforcedDays = cc.TRACKING_RAW_IDENTIFIER_RETENTION?.defaultDays
  check("T46 POSITIVE the retention notice shows the SAME number the code enforces (TRACKING_RAW_IDENTIFIER_RETENTION) — never a second number",
    !!ret && typeof enforcedDays === "number" && ret.text.includes(`after ${enforcedDays} days`) && !ret.text.includes("{retention_days}"), ret?.text)

  // ═══ T46 · THE ONE DECISION ════════════════════════════════════════════════════════════════════════════════════════════════
  section("T46  the ONE pure decision — notice default, GPC, opt-in region, a stored choice")
  const decide = typeof cc.siteTrackingChoices === "function" ? cc.siteTrackingChoices : null
  const fromCookie = (c: string) => (typeof cc.siteChoicesFromCookieHeader === "function" ? cc.siteChoicesFromCookieHeader(c) : null)
  const d0 = decide?.({ cookieValue: null, gpc: false })
  check("T46 POSITIVE no choice, no signal → tracking KEPT (analytics + marketing on, the owner's ruling) and the banner is shown", !!d0 && d0.analytics && d0.marketing && d0.basis === "notice_default" && d0.needsAcknowledgment, d0)
  const dGpc = decide?.({ cookieValue: null, gpc: true })
  check("T46 NEGATIVE Global Privacy Control → analytics AND marketing off, the banner shows the signal-honored notice", !!dGpc && !dGpc.analytics && !dGpc.marketing && dGpc.basis === "gpc" && dGpc.gpc, dGpc)
  const dEu = decide?.({ cookieValue: null, gpc: false, optInRegion: true })
  check("T46 NEGATIVE an opt-in region (no choice yet) → nothing non-essential until chosen", !!dEu && !dEu.analytics && !dEu.marketing && dEu.basis === "opt_in_region_default", dEu)
  check("T46 POSITIVE the opt-in-region heuristic reads the browser's time zone (Europe/* yes, America/* no) — never an IP address",
    typeof cc.isOptInRegionTimeZone === "function" && cc.isOptInRegionTimeZone("Europe/Dublin") && !cc.isOptInRegionTimeZone("America/Chicago") && !cc.isOptInRegionTimeZone(null))
  const decline = fromCookie(choiceCookie(ackVersion, false, false, false))
  const dDecl = decide?.({ cookieValue: decline, gpc: false })
  check("T46 NEGATIVE a stored decline wins over the notice default (no signal needed) and is not asked again", !!dDecl && !dDecl.analytics && !dDecl.marketing && dDecl.basis === "chosen" && !dDecl.needsAcknowledgment, dDecl)
  const yesBefore = fromCookie(choiceCookie(ackVersion, true, true, false))
  const dOver = decide?.({ cookieValue: yesBefore, gpc: true })
  check("T46 NEGATIVE a 'yes' given BEFORE the browser sent GPC does not override the signal (off, and the banner asks again)", !!dOver && !dOver.analytics && !dOver.marketing && dOver.basis === "gpc" && dOver.needsAcknowledgment, dOver)
  const yesWith = fromCookie(choiceCookie(ackVersion, true, false, true))
  const dWith = decide?.({ cookieValue: yesWith, gpc: true })
  check("T46 POSITIVE CONTROL a choice made WHILE the signal was on (the person saw the notice) is honored — 11 CCR § 7025(c)(3)", !!dWith && dWith.analytics && !dWith.marketing && dWith.basis === "chosen_over_gpc", dWith)
  const dOld = decide?.({ cookieValue: fromCookie(choiceCookie("website-acknowledgment-1999-01-01.draft", false, false, false)), gpc: false })
  check("T46 POSITIVE a NEW acknowledgment text asks again — but an earlier decline is never forgotten in the meantime", !!dOld && !dOld.analytics && !dOld.marketing && dOld.needsAcknowledgment, dOld)
  const dBad = decide?.({ cookieValue: encodeURIComponent("v1|x|a1|m1"), gpc: false })
  check("T46 NEGATIVE a malformed cookie is NO choice (the notice default with the banner shown), never a guessed 'chosen yes'", !!dBad && dBad.basis === "notice_default" && dBad.needsAcknowledgment && dBad.stored === null, dBad)
  const round = typeof cc.serializeSiteChoices === "function" ? cc.serializeSiteChoices({ ackVersion, analytics: true, marketing: false, gpcSeen: false, chosenAtMs: NOW }) : null
  check("T46 POSITIVE the banner's serializer and the server's reader agree byte for byte (cookie → choice)", !!round && decide?.({ cookieValue: fromCookie(`a=1; vip_privacy_choices=${round}; b=2`), gpc: false })?.basis === "chosen")
  const mayLoad = typeof cc.siteAnalyticsMayLoad === "function" ? cc.siteAnalyticsMayLoad : null
  check("T46 NEGATIVE inside a frame (an embedded widget, where the banner is never shown) analytics load only on a choice actually made",
    !!mayLoad && !mayLoad(d0, true) && mayLoad(d0, false) && mayLoad(decide?.({ cookieValue: fromCookie(choiceCookie(ackVersion, true, true, false)), gpc: false }), true) && !mayLoad(dGpc, false) && !mayLoad(null, false))

  // ═══ T46 · THE BANNER ══════════════════════════════════════════════════════════════════════════════════════════════════════
  section("T46  the banner — on every page through the root layout, Vercel Analytics gated behind it, layered and accessible")
  const layout = code("app/layout.tsx")
  const boxes = code("app/components/forms/ConsentBoxes.tsx")
  const bannerAt = boxes.indexOf("export function SiteConsentBanner")
  const banner = bannerAt >= 0 ? boxes.slice(bannerAt) : ""
  check("T46 POSITIVE the root layout renders the banner (every page, public pages included) and no ungated analytics of its own",
    /<SiteConsentBanner\s*\/>/.test(layout) && /from ['"]@\/app\/components\/forms\/ConsentBoxes['"]/.test(layout) && !/<Analytics\b/.test(layout) && !/@vercel\/analytics/.test(layout))
  const gated = (src: string) => /\{\s*analyticsOn\s*&&\s*<Analytics\s+beforeSend=\{beforeSend\}\s*\/>\s*\}/.test(src) && /analyticsAllowed\.current\s*\?\s*event\s*:\s*null/.test(src)
  check("T46 POSITIVE Vercel Analytics loads ONLY while analytics is on, and its beforeSend drops every event once the choice is off", gated(banner) && /siteAnalyticsMayLoad\(/.test(banner))
  check("T46 POSITIVE CONTROL the gate finder rejects an ungated <Analytics />", !gated(banner.replace(/\{\s*analyticsOn\s*&&\s*<Analytics\s+beforeSend=\{beforeSend\}\s*\/>\s*\}/, "<Analytics />")))
  check("T46 POSITIVE the banner offers 'Accept all', 'Necessary only' and 'Choose' — the decline is the SAME button style as the accept",
    /className=\{BUTTON\}[^\n]*?>Accept all</.test(banner) && /className=\{BUTTON\}[^\n]*?>Necessary only</.test(banner) && /className=\{BUTTON\}[^\n]*?>Choose</.test(banner) && />Save my choices</.test(banner))
  check("T46 POSITIVE CONTROL the button finder rejects a decline styled as a bare link", !/className=\{BUTTON\}[^\n]*?>Necessary only</.test(`<button type="button" className={BUTTON}>Accept all</button>\n<a className="text-xs underline">Necessary only</a>`))
  check("T46 POSITIVE layered: it links the privacy notice, the terms and the privacy-requests page (the rights-request entry point), and reopens on #cookie-choices",
    /href=\{PRIVACY_NOTICE_HREF\}/.test(banner) && /TERMS_HREF/.test(banner) && /PRIVACY_REQUESTS_HREF/.test(banner) && /SITE_CHOICES_HASH/.test(banner) && /"\/privacy\/request"/.test(boxes) && /"\/legal"/.test(boxes) && cc.SITE_CHOICES_HASH === "#cookie-choices" && has("app/privacy/request") && has("app/legal/page.tsx"))
  check("T46 POSITIVE the banner reads Global Privacy Control in the browser and the choice through the ONE decision; its words come from the store",
    /globalPrivacyControl/.test(boxes) && /siteTrackingChoices\(/.test(boxes) && /renderSiteWording\("website_acknowledgment"/.test(banner) && /SITE_NOTICE_CATEGORIES\.map\(/.test(banner) && /renderSiteWording\(c\.wording/.test(banner) && /CONSENT_WORDING_HELD_LABEL/.test(banner)
    && Array.isArray(cc.SITE_NOTICE_CATEGORIES) && cc.SITE_NOTICE_CATEGORIES.some((c: any) => c.wording === "cookie_category_analytics" && c.switchId === "analytics") && cc.SITE_NOTICE_CATEGORIES.some((c: any) => c.wording === "cookie_category_marketing" && c.switchId === "marketing"))
  check("T46 POSITIVE accessible: a labelled non-modal region, native checkboxes with labels (each switch's label names its input's id), a polite live region, nothing pre-checked",
    /role="region"/.test(banner) && /aria-labelledby="site-consent-title"/.test(banner) && /htmlFor=\{`site-consent-\$\{c\.switchId\}`\}/.test(banner) && /id=\{`site-consent-\$\{c\.switchId\}`\}/.test(banner) && /type="checkbox"/.test(banner) && /aria-live="polite"/.test(banner) && !/defaultChecked|checked=\{\s*true\s*\}/.test(boxes))
  check("T46 POSITIVE the banner adds NO module to the import graph — it lives in the module every C15 form already loads", bannerAt >= 0 && !has("app/components/forms/SiteConsentBanner.tsx") && !has("app/components/SiteConsentBanner.tsx"))

  // ═══ T46 · THE WIDGET'S VISIT TRACKER ══════════════════════════════════════════════════════════════════════════════════════
  section("T46  the widget's visit tracker (POST app/api/track/visitor) honors the choice — driven")
  {
    G.__E1.mem = memSupabase({ brokerages: [{ id: B1, slug: "alpha", name: BRAND, widget_enabled: true, status: "active", deleted_at: null, website: null }] }, { uuidIds: true })
    const visitorRoute = await tryLoad("app/api/track/visitor/route.ts")
    const { NextRequest } = await import("next/server")
    let ipN = 10
    const postVisit = (headers: Record<string, string>) => visitorRoute.POST(new NextRequest(`${ORIGIN}/api/track/visitor`, {
      method: "POST", body: JSON.stringify({ brokerage_slug: "alpha", visitor_id: `v-${ipN}`, page_visited: "https://tenant.example/", time_spent: 3 }),
      headers: { "x-forwarded-for": `192.0.2.${ipN++}`, host: "app.test", "content-type": "application/json", origin: ORIGIN, referer: `${ORIGIN}/widget/alpha`, ...headers },
    }))
    G.__E1.track = []
    const ok = await drive(() => postVisit({}))
    check("T46 POSITIVE CONTROL a visit with no choice and no signal is recorded (tracking kept)", (ok.r as any)?.status === 200 && G.__E1.track.length === 1, ok.threw ?? (ok.r as any)?.status)
    G.__E1.track = []
    const gpc = await drive(() => postVisit({ "sec-gpc": "1" }))
    check("T46 NEGATIVE a visit from a browser sending Global Privacy Control writes NOTHING (the page still answers 200)", (gpc.r as any)?.status === 200 && G.__E1.track.length === 0, { threw: gpc.threw, writes: G.__E1.track.length })
    G.__E1.track = []
    const off = await drive(() => postVisit({ cookie: choiceCookie(ackVersion, false, true, false) }))
    check("T46 NEGATIVE a visit whose stored analytics choice is off writes NOTHING", (off.r as any)?.status === 200 && G.__E1.track.length === 0, { threw: off.threw, writes: G.__E1.track.length })
  }

  // ═══ T46 · RETENTION, DRIVEN ═══════════════════════════════════════════════════════════════════════════════════════════════
  section("T46  retention applied by code — sweepTrackingIdentifierRetention, driven")
  {
    const er = await tryLoad("lib/privacy/visitor-data-erasure.ts")
    const sweep = er.sweepTrackingIdentifierRetention
    const effective = Date.parse(String(er.TRACKING_RETENTION_EFFECTIVE_AT ?? ""))
    const tables: Array<{ t: string; cols: string[]; at: string }> = Array.isArray(er.TRACKING_IDENTIFIER_TABLES) ? er.TRACKING_IDENTIFIER_TABLES.map((x: any) => ({ t: x.table, cols: [...x.columns], at: x.at })) : []
    check("T46 POSITIVE the sweep exists with an effective day and covers every tracking table that holds a raw identifier (six)", typeof sweep === "function" && Number.isFinite(effective) && tables.length === 6, er.__err ?? tables.map((x) => x.t))
    if (typeof sweep === "function" && Number.isFinite(effective) && tables.length > 0) {
      const at = (offsetDays: number) => new Date(effective + offsetDays * DAY).toISOString()
      const RUN = new Date(effective + 60 * DAY)
      const ident = (cols: string[]) => Object.fromEntries(cols.map((c) => [c, c === "ip_address" ? "203.0.113.7" : c === "user_agent" ? IPHONE : "fp-abc123"]))
      const seed: Record<string, Row[]> = {
        brokerage_settings: [
          { id: id(), brokerage_id: B1, settings: {} },
          { id: id(), brokerage_id: B2, settings: { privacy: { tracking_identifier_retention_days: 3 } } },
          { id: id(), brokerage_id: B3, settings: { privacy: { tracking_identifier_retention_days: 400 } } },
        ],
        contact_consent_events: [{ id: "evidence-1", brokerage_id: B1, ip_address: "203.0.113.7", user_agent: IPHONE, captured_at: at(5) }],
      }
      for (const { t, cols, at: col } of tables) {
        seed[t] = [
          { id: `${t}-old`, brokerage_id: B1, [col]: at(5), ...ident(cols) },
          { id: `${t}-recent`, brokerage_id: B1, [col]: at(45), ...ident(cols) },
          { id: `${t}-legacy`, brokerage_id: B1, [col]: at(-10), ...ident(cols) },
          { id: `${t}-b1-10d`, brokerage_id: B1, [col]: at(50), ...ident(cols) },
          { id: `${t}-b2-10d`, brokerage_id: B2, [col]: at(50), ...ident(cols) },
          { id: `${t}-b3-old`, brokerage_id: B3, [col]: at(5), ...ident(cols) },
        ]
      }
      const mem = memSupabase(seed, { uuidIds: true })
      const res = await drive(() => sweep(mem, { now: RUN }))
      const r: any = res.r
      const rowOf = (t: string, rid: string) => (mem.tables[t] ?? []).find((x) => x.id === rid) ?? {}
      const allNull = (t: string, rid: string, cols: string[]) => cols.every((c) => rowOf(t, rid)[c] === null)
      const allKept = (t: string, rid: string, cols: string[]) => cols.every((c) => rowOf(t, rid)[c] !== null && rowOf(t, rid)[c] !== undefined)
      check("T46 POSITIVE identifiers older than the default window (55 days > 30) are CLEARED on every tracking table — the row itself stays (still counted)",
        r?.ok === true && tables.every(({ t, cols }) => allNull(t, `${t}-old`, cols) && !!rowOf(t, `${t}-old`).id), { r, sample: rowOf(tables[0].t, `${tables[0].t}-old`) })
      check("T46 POSITIVE CONTROL identifiers inside the window (15 days) are KEPT — the sweep is not clearing everything", tables.every(({ t, cols }) => allKept(t, `${t}-recent`, cols)))
      check("T46 NEGATIVE legacy rows (before the effective day — directive Q17) are NOT touched, and are COUNTED for the owner with their purpose",
        tables.every(({ t, cols }) => allKept(t, `${t}-legacy`, cols)) && Object.keys(r?.legacyHeld ?? {}).length === tables.reduce((n, x) => n + x.cols.length, 0) && Object.values(r?.legacyHeld ?? {}).every((v: any) => v.atLeast === 1 && !!v.purpose), r?.legacyHeld)
      check("T46 POSITIVE a tenant's own window applies, clamped to the bounds: asked 3 → 7 days (a 10-day-old identifier cleared in that tenant, kept in the default tenant); asked 400 → 90 (a 55-day-old one kept)",
        r?.tenantWindows?.[B2] === 7 && r?.tenantWindows?.[B3] === 90 && tables.every(({ t, cols }) => allNull(t, `${t}-b2-10d`, cols) && allKept(t, `${t}-b1-10d`, cols) && allKept(t, `${t}-b3-old`, cols)), r?.tenantWindows)
      check("T46 NEGATIVE consent evidence keeps its IP (the proof of the consent) — the sweep never touches contact_consent_events", rowOf("contact_consent_events", "evidence-1").ip_address === "203.0.113.7" && !mem.writes.some((w) => w.table === "contact_consent_events"))
      check("T46 POSITIVE the count is what the database answered (`.select('id')`ed updates), per table and column", r?.ok === true && tables.every(({ t, cols }) => cols.every((c) => r.cleared?.[`${t}.${c}`] === 2)), r?.cleared)
      const refusing = memSupabase(seed, { uuidIds: true, refuse: { embed_sessions: "permission denied for table embed_sessions" } })
      const fc = await drive(() => sweep(refusing, { now: RUN }))
      check("T46 NEGATIVE a refused statement FAILS the sweep closed and names the table — 'nobody cleared it' never reads as 'cleared'", (fc.r as any)?.ok === false && /embed_sessions/.test(String((fc.r as any)?.error)), fc.r)
      const realNow = await drive(() => sweep(memSupabase(seed, { uuidIds: true })))
      check("T46 POSITIVE CONTROL with no clock injected (the cron's own call) the sweep answers ok — what it clears then depends on the date, so only the answer is judged", (realNow.r as any)?.ok === true, realNow)
    }
    const cron = code("app/api/cron/identity-orphan-sweep/route.ts")
    check("T46 POSITIVE the rule runs daily in the data_steward's cron, and a refusal is recorded as a cron FAILURE (stage tracking-retention)",
      /sweepTrackingIdentifierRetention\(svc\)/.test(cron) && /!retention\.ok[\s\S]{0,200}recordCronFailureAction[\s\S]{0,200}stage:\s*"tracking-retention"/.test(cron))
  }

  // ═══ T47 · ANONYMOUS STAYS ANONYMOUS ═══════════════════════════════════════════════════════════════════════════════════════
  section("T47 / T55  the REAL scan door (GET app/api/qr/scan) — anonymous stays anonymous; confidence only from what the business sent")
  {
    const tracked = await tryLoad("lib/marketing/tracked-qr.ts")
    const crypto = await tryLoad("lib/security/secret-crypto.ts")
    const scanRoute = await tryLoad("app/api/qr/scan/route.ts")
    const { NextRequest } = await import("next/server")
    const Q_GEN = id(), Q_CAMP = id(), Q_CAMPL = id()
    const SLUG_GEN = "tokgeneric000000000001", SLUG_CAMP = "tokcampaign00000000001", SLUG_CAMPL = "tokcampaignlead0000001"
    const IP = "203.0.113.9"
    const evidence = typeof tracked.qrScanEvidence === "function" ? tracked.qrScanEvidence({ qrCodeId: Q_GEN, ip: IP, userAgent: IPHONE, referrer: null }) : { visitorKey: "k" }
    const code0 = (qid: string, slug: string, purpose: string) => ({ id: qid, brokerage_id: B1, agent_id: null, slug, label: slug, purpose, destination_type: "listing", target_url: `${ORIGIN}/listings/LA`, is_active: true, expires_at: null, scan_count: 1, mint_context: {} })
    const world = () => memSupabase({
      brokerages: [{ id: B1, name: BRAND, website: null }], tenant_custom_domains: [], brokerage_brand_settings: [],
      contacts: [contactRow(C_ANN, B1)], leads: [{ id: L_LEE, brokerage_id: B1, is_active: true, opt_out_channels: [] }],
      qr_codes: [code0(Q_GEN, SLUG_GEN, "listing"), code0(Q_CAMP, SLUG_CAMP, "campaign"), code0(Q_CAMPL, SLUG_CAMPL, "campaign")],
      // Ann scanned this generic code a few minutes ago from this very network and phone, and her consented form linked THAT scan.
      qr_scan_events: [{ id: "prior-ann", qr_code_id: Q_GEN, brokerage_id: B1, contact_id: C_ANN, visitor_key: evidence.visitorKey, traffic_class: "human_likely", scanned_at: new Date(NOW - 5 * 60_000).toISOString() }],
      direct_mail_campaigns: [{ id: "dm-ann", brokerage_id: B1, qr_code_id: Q_CAMP, contact_id: C_ANN, lead_id: null }, { id: "dm-lee", brokerage_id: B1, qr_code_id: Q_CAMPL, contact_id: null, lead_id: L_LEE }],
      direct_mail_responses: [], mail_response_tracking: [], lifecycle_events: [], self_heal_events: [], agent_action_ledger: [],
    }, { uuidIds: true })
    const scan = async (slug: string, extra: Record<string, string> = {}, grant?: string) => {
      const qs = `?slug=${slug}${grant ? `&g=${encodeURIComponent(grant)}` : ""}`
      const res = await drive(() => scanRoute.GET(new NextRequest(`${ORIGIN}/api/qr/scan${qs}`, { headers: { "user-agent": IPHONE, "x-forwarded-for": IP, ...extra } })))
      const mem = G.__E1.mem as MemClient
      const lastScan = (mem.tables.qr_scan_events ?? []).at(-1)
      const lastEvent = (mem.tables.lifecycle_events ?? []).filter((e) => e.event_type === "qr_scan_received").at(-1)
      return { status: (res.r as any)?.status, threw: res.threw, lastScan, meta: lastEvent?.metadata ?? null, emitted: G.__E1.emitted.at(-1) ?? null }
    }
    const sealer = { seal: crypto.encryptSecret, open: crypto.decryptSecret, isSealed: crypto.isEncrypted }
    const grantFor = (qid: string) => {
      const m = typeof tracked.mintQrPersonalGrant === "function" ? tracked.mintQrPersonalGrant(sealer, { qrCodeId: qid, brokerageId: B1, subject: { kind: "contact", id: C_ANN } }) : null
      return m?.ok ? m.grant as string : undefined
    }

    G.__E1.mem = world(); G.__E1.emitted = []
    const generic = await scan(SLUG_GEN)
    check("T47 NEGATIVE a GENERIC code scanned from the same network and phone as a known contact (whose own earlier scan is linked) stays ANONYMOUS — no person on the scan row or the event",
      generic.status === 302 && generic.lastScan?.id !== "prior-ann" && generic.lastScan?.contact_id == null && generic.meta?.personal === "anonymous" && !generic.emitted?.contactId, generic)
    check("T55 POSITIVE the scan event states its identity confidence — 'anonymous' for a generic code (never raised by network or browser)", generic.meta?.identity_confidence === "anonymous", generic.meta)

    G.__E1.mem = world(); G.__E1.emitted = []
    const grant = grantFor(Q_GEN)
    const known = await scan(SLUG_GEN, {}, grant)
    check("T55 POSITIVE CONTROL a sealed personal grant the business put on the person's own piece → known_recipient, the Contact attached", !!grant && known.lastScan?.contact_id === C_ANN && known.meta?.identity_confidence === "known_recipient" && known.emitted?.contactId === C_ANN, known)

    G.__E1.mem = world(); G.__E1.emitted = []
    const gpcGrant = await scan(SLUG_GEN, { "sec-gpc": "1" }, grant)
    check("T47 NEGATIVE the SAME personal grant from a browser sending Global Privacy Control → anonymous: no Contact on the scan, no person on the event",
      !!grant && gpcGrant.status === 302 && gpcGrant.lastScan?.contact_id == null && gpcGrant.meta?.personal === "anonymous" && gpcGrant.meta?.identity_confidence === "anonymous" && !gpcGrant.emitted?.contactId, gpcGrant)

    G.__E1.mem = world(); G.__E1.emitted = []
    const mOff = await scan(SLUG_GEN, { cookie: choiceCookie(ackVersion, true, false, false) }, grant)
    check("T47 NEGATIVE the same grant when the visitor's stored marketing choice is off → anonymous", !!grant && mOff.lastScan?.contact_id == null && mOff.meta?.identity_confidence === "anonymous", mOff)

    G.__E1.mem = world(); G.__E1.emitted = []
    const before = (G.__E1.mem as MemClient).tables.qr_scan_events.length
    const aOff = await scan(SLUG_GEN, { cookie: choiceCookie(ackVersion, false, true, false), referer: "https://news.example/story?id=9" })
    const aRow = aOff.lastScan ?? {}
    check("T46 NEGATIVE analytics off → the scan is still COUNTED, with no visitor key, no device class and no referring host",
      (G.__E1.mem as MemClient).tables.qr_scan_events.length === before + 1 && aRow.visitor_key == null && aRow.device_class == null && aRow.referrer == null && !!aRow.traffic_class, aRow)
    G.__E1.mem = world(); G.__E1.emitted = []
    const aOn = await scan(SLUG_GEN, { referer: "https://news.example/story?id=9" })
    check("T46 POSITIVE CONTROL with no choice the scan keeps the permitted context (visitor key, device class, referring HOST only)", !!aOn.lastScan?.visitor_key && aOn.lastScan?.device_class === "mobile" && aOn.lastScan?.referrer === "news.example", aOn.lastScan)

    G.__E1.mem = world(); G.__E1.emitted = []
    const camp = await scan(SLUG_CAMP)
    const respAnn = ((G.__E1.mem as MemClient).tables.direct_mail_responses ?? []).at(-1)
    check("T55 POSITIVE CONTROL a 1:1 mailing's code → addressed_recipient: the response names the piece's addressee (the piece, not proof of the person)", respAnn?.contact_id === C_ANN && camp.meta?.identity_confidence === "addressed_recipient" && respAnn?.response_metadata?.identity_confidence === "addressed_recipient", { camp: camp.meta, respAnn })
    G.__E1.mem = world(); G.__E1.emitted = []
    const campGpc = await scan(SLUG_CAMP, { "sec-gpc": "1" })
    const respGpc = ((G.__E1.mem as MemClient).tables.direct_mail_responses ?? []).at(-1)
    check("T47 NEGATIVE under GPC the same mailing's response is still COUNTED, with no person attached and an anonymous confidence",
      !!respGpc && respGpc.campaign_id === "dm-ann" && respGpc.contact_id == null && respGpc.lead_id == null && campGpc.lastScan?.contact_id == null && campGpc.meta?.identity_confidence === "anonymous", { respGpc, meta: campGpc.meta })
    G.__E1.mem = world(); G.__E1.emitted = []; G.__E1.ingest = []
    await scan(SLUG_CAMPL, { "sec-gpc": "1" })
    const respLee = ((G.__E1.mem as MemClient).tables.direct_mail_responses ?? []).at(-1)
    check("T47 NEGATIVE a lead mailing scanned under GPC never reaches the lead's timeline (no lead on the response, no signal ingested)", !!respLee && respLee.lead_id == null && G.__E1.ingest.length === 0, { respLee, ingest: G.__E1.ingest.length })
    G.__E1.mem = world(); G.__E1.emitted = []; G.__E1.ingest = []
    await scan(SLUG_CAMPL)
    check("T47 POSITIVE CONTROL the same lead mailing with no signal reaches the lead (the gate is the choice, not a broken door)", G.__E1.ingest.length === 1 && G.__E1.ingest[0]?.leadId === L_LEE, G.__E1.ingest)

    const qc = await tryLoad("lib/marketing/qr-contract.ts")
    const conf = qc.qrScanIdentityConfidence
    check("T55 POSITIVE (pure) grant → known_recipient; 1:1 piece → addressed_recipient; nothing → anonymous; recognition off → anonymous whatever else is true",
      typeof conf === "function" && conf({ grantSubject: { kind: "contact", id: "c" }, oneToOneRecipient: false, recognitionAllowed: true }) === "known_recipient" && conf({ grantSubject: null, oneToOneRecipient: true, recognitionAllowed: true }) === "addressed_recipient"
        && conf({ grantSubject: null, oneToOneRecipient: false, recognitionAllowed: true }) === "anonymous" && conf({ grantSubject: { kind: "contact", id: "c" }, oneToOneRecipient: true, recognitionAllowed: false }) === "anonymous")
    const sig = code("lib/marketing/qr-contract.ts").match(/export function qrScanIdentityConfidence\(input:\s*\{([\s\S]*?)\}\)/)?.[1] ?? ""
    check("T55 NEGATIVE the confidence function cannot be handed a network or browser signal — its input names no IP, visitor key, browser string or fingerprint", sig.length > 0 && !/\bip\b|visitorKey|userAgent|fingerprint|network/i.test(sig), sig)
    check("T55 POSITIVE CONTROL the signature finder sees an IP input when one is planted", /\bip\b|visitorKey/i.test("grantSubject: X; ip: string | null"))
    const submit = code("app/api/qr/submit/route.ts")
    check("T47 POSITIVE the QR form links its own earlier scan ONLY when recognition is allowed (marketing on, no GPC) — the SAME decision",
      /siteTrackingChoices\(/.test(submit) && /!siteChoice\.marketing\s*\?\s*\{\s*data:\s*null/.test(submit) && /\.eq\('visitor_key', submitEvidence\.visitorKey\)/.test(submit))
  }

  // ═══ T48 · PHONE ON EVERY FORM, NEVER A CONSENT ═══════════════════════════════════════════════════════════════════════════
  section("T48  phone on every capture form — collected, validated, optional; never a marketing consent")
  {
    check("T48 POSITIVE (pure) the ONE phone check: empty is fine (optional); a US 10-digit number and a + international number pass",
      typeof cc.phoneFieldProblem === "function" && cc.phoneFieldProblem("") === null && cc.phoneFieldProblem("305 555 0123") === null && cc.phoneFieldProblem("(305) 555-0123") === null && cc.phoneFieldProblem("1-305-555-0123") === null && cc.phoneFieldProblem("+44 20 7946 0958") === null)
    check("T48 NEGATIVE (pure) a short number, letters, or an area code starting 0/1 is refused in plain English", typeof cc.phoneFieldProblem === "function" && !!cc.phoneFieldProblem("555-0123") && !!cc.phoneFieldProblem("call me") && !!cc.phoneFieldProblem("(105) 555-0123") && !/[a-z]+_[a-z]+/.test(String(cc.phoneFieldProblem("555-0123"))))

    const fr = await tryLoad("app/forms/[slug]/FormRenderer.tsx")
    const noPhone = await renderHtml(fr, "default", { form: { id: "f1", slug: "open-house", fields: [{ key: "first_name", label: "First name", type: "text", required: true }, { key: "email", label: "Email", type: "email", required: true }], tcpa_disclosure_text: null, thank_you_message: null, redirect_url: null }, consentBrandName: BRAND })
    const telCount = (html: string) => (html.match(/type="tel"/g) ?? []).length
    check("T48 POSITIVE a configured /forms page that asks for no phone renders an OPTIONAL phone field (key phone, type tel, not required)",
      telCount(noPhone.html) === 1 && /id="phone"/.test(noPhone.html) && /Phone \(optional\)/.test(noPhone.html) && !/id="phone"[^>]*required/.test(noPhone.html), noPhone.err ?? noPhone.html.slice(0, 300))
    const withPhone = await renderHtml(fr, "default", { form: { id: "f2", slug: "f2", fields: [{ key: "email", label: "Email", type: "email" }, { key: "mobile", label: "Mobile", type: "tel", required: true }], tcpa_disclosure_text: null, thank_you_message: null, redirect_url: null }, consentBrandName: BRAND })
    check("T48 POSITIVE CONTROL a form that already asks for a phone gets no second one (and keeps its own required rule)", telCount(withPhone.html) === 1 && /id="mobile"/.test(withPhone.html), withPhone.err)
    const gcf = await tryLoad("app/components/lead-magnet-forms/GenericCaptureForm.tsx")
    const magnet = await renderHtml(gcf, "GenericCaptureForm", { formId: "m1", brokerageId: B1, fields: [{ name: "first_name", label: "First name", type: "text", required: true }, { name: "email", label: "Email", type: "email", required: true }], consentBrandName: BRAND })
    check("T48 POSITIVE a lead-magnet form whose schema asks for no phone renders an OPTIONAL phone field (gcf-phone, type tel)", telCount(magnet.html) === 1 && /id="gcf-phone"/.test(magnet.html) && /Phone \(optional\)/.test(magnet.html), magnet.err ?? magnet.html.slice(0, 200))
    const demo = await renderHtml(await tryLoad("app/demo/demo-request-form.tsx"), "DemoRequestForm", {})
    const started = await renderHtml(await tryLoad("app/get-started/get-started-form.tsx"), "GetStartedForm", {})
    check("T48 POSITIVE the platform's demo and get-started forms each render an optional phone field with the phone note beside it",
      telCount(demo.html) === 1 && telCount(started.html) === 1 && /data-consent-wording="phone_field_note"/.test(demo.html) && /data-consent-wording="phone_field_note"/.test(started.html), { demo: demo.err, started: started.err })
    const cb = await tryLoad("app/components/forms/ConsentBoxes.tsx")
    const boxesHtml = await renderHtml(cb, "ConsentBoxes", { door: "web_form", brandName: BRAND, value: cc.EMPTY_CONSENT_VALUE, onChange: () => {} })
    check("T48 POSITIVE every C15 form says, beside its boxes, that the phone number is for the reply and is NOT a marketing sign-up (held draft shown with its label)",
      /data-consent-wording="phone_field_note"/.test(boxesHtml.html) && /does not sign you up for marketing calls or texts/.test(boxesHtml.html) && boxesHtml.html.includes(BRAND) && /HELD FOR OWNER/.test(boxesHtml.html), boxesHtml.err)
    check("T48 NEGATIVE no box is pre-checked in the rendered component (the phone note adds no box)", !/checked=""/.test(boxesHtml.html) && (boxesHtml.html.match(/type="checkbox"/g) ?? []).length >= 2)

    // the platform action validates on the server (the browser's check is a convenience)
    G.__E1.mem = memSupabase({ platform_prospects: [], superadmin_audit_log: [], platform_settings: [], platform_contract_templates: [], public_door_decisions: [], rate_limit_events: [], self_heal_events: [] }, { uuidIds: true, stampCreatedAt: true })
    const pg = await tryLoad("app/actions/superadmin/platform-growth.ts")
    const bad = await drive(() => pg.capturePlatformProspectAction({ name: "Dana", email: "dana.bad@example.test", phone: "555-0123", company: "Acme", roleInterest: "brokerage" }))
    const good = await drive(() => pg.requestPlatformDemoAction({ name: "Dana", email: "dana.good@example.test", phone: "(305) 555-0123", company: "Acme", roleInterest: "brokerage" }))
    const prospects = (G.__E1.mem as MemClient).tables.platform_prospects ?? []
    check("T48 NEGATIVE the get-started action REFUSES an invalid phone on the server and writes no prospect", (bad.r as any)?.ok === false && /phone number/i.test(String((bad.r as any)?.error)) && !prospects.some((p) => p.email === "dana.bad@example.test"), bad)
    check("T48 POSITIVE CONTROL the demo action stores a valid phone on the prospect's own phone column", (good.r as any)?.ok === true && prospects.some((p) => p.email === "dana.good@example.test" && p.phone === "(305) 555-0123"), { good, prospects: prospects.map((p) => ({ e: p.email, ph: p.phone })) })

    // THE CENSUS — every capture surface the inventory finds that renders an email input or the C15 component carries a phone field
    const inv = await import(pathToFileURL(join(process.cwd(), "scripts/capture-surface-inventory.ts")).href)
    const r = inv.detectCaptureSurfaces(ROOT)
    const EXCLUDED: Record<string, string> = {
      "app/login/page.tsx": "sign-in, not a capture",
      "app/portal/login/page.tsx": "sign-in, not a capture",
      "app/privacy/request/dsar-form.tsx": "a privacy-rights request — the directive forbids making phone a condition there",
      "app/showings/feedback/[token]/feedback-form.tsx": "feedback from a party already known by its tokenized link",
      "app/components/portal/CollaborativeSearchDashboard.tsx": "a signed-in client inviting a co-searcher by email — not the visitor's own capture",
      "app/components/home-value/ListingAppointmentCard.tsx": "a follow-up step on a contact already captured (with phone) by the home-value form",
      "app/get-started/trial-funnel-form.tsx": "NOT DONE — account sign-up (signupBrokerageAction takes no phone); reported",
    }
    const hasPhone = (s: string) => /type=\{?\s*["']tel["']|type:\s*["']tel["']|\?\s*["']tel["']|formHasPhoneField\(|autoComplete=\{?["']tel["']/.test(s)
    const surfaces = (r.found as Array<{ file: string; signals: string[] }>).filter((s) => s.file.endsWith(".tsx")).filter((s) => { const src = code(s.file); return /type=\{?\s*["']email["']|<ConsentBoxes\b/.test(src) })
    const missing = surfaces.filter((s) => !EXCLUDED[s.file] && !hasPhone(code(s.file))).map((s) => s.file)
    console.log(`  · census: ${surfaces.length} capture surfaces with an email input or the C15 component (of ${r.found.length} found over ${r.denominator} files); ${Object.keys(EXCLUDED).length} excluded by name`)
    check(`T48 POSITIVE every capture surface asks for a phone number (${surfaces.length - missing.length - surfaces.filter((s) => EXCLUDED[s.file]).length} carry one, ${missing.length} missing)`, surfaces.length >= 20 && missing.length === 0, missing)
    check("T48 POSITIVE CONTROL the census flags a planted email-only form, and passes the same form with a tel input", !hasPhone(`<input type="email" />`) && hasPhone(`<input type="email" /><input type="tel" />`))
    check("T48 POSITIVE the exclusions are real files (a stale exclusion would hide a form)", Object.keys(EXCLUDED).every((f) => has(f)), Object.keys(EXCLUDED).filter((f) => !has(f)))

    // a phone number with only the service box is not permission to market by phone or text — driven through the listing door
    const LA = id(), AG = id()
    const lm = memSupabase({
      brokerages: [{ id: B1, name: BRAND }], agents: [{ id: AG, brokerage_id: B1, first_name: "Ann", last_name: "Agent", user_id: null, is_active: true, team_id: null }],
      listings: [{ id: LA, brokerage_id: B1, agent_id: AG, status: "active", deleted_at: null, address: "1 Harbor Way" }],
      contacts: [], leads: [], contact_consent_events: [], listing_inquiries: [], people: [], person_identities: [], lifecycle_events: [],
      agent_action_ledger: [], notifications: [], users: [], brokerage_brand_settings: [], privacy_acceptances: [], self_heal_events: [],
    }, { uuidIds: true, stampCreatedAt: true })
    G.__E1.mem = lm
    const statuses = await tryLoad("lib/listings/listing-status-sync.ts")
    if (typeof statuses.publiclyVisibleListingStatuses === "function") lm.tables.listings[0].status = statuses.publiclyVisibleListingStatuses()[0] ?? "active"
    const ll = await tryLoad("app/actions/listing-landing.ts")
    const rcc = await tryLoad("lib/kernel/compliance/require-contact-consent.ts")
    // wave 159 (lane Y9, c15:2026-12-09): the text box ticked IS Box B — texts and calls together (a half box grants neither), read off the wording.
    const sub = (sms: boolean) => cc.consentSubmissionFor({ serviceDelivery: true, marketing: { email: false, sms, voice: sms && cc.consentComponentWording({ door: "listing_inquiry", brandName: BRAND }).boxA !== null, direct_mail: false } }, { door: "listing_inquiry", brandName: BRAND })
    const svcOnly = await drive(() => ll.submitListingInquiry({ listingId: LA, name: "Pat Buyer", email: "pat.svc@example.test", phone: PHONE, message: "Still available?", consent: sub(false) }))
    const withSms = await drive(() => ll.submitListingInquiry({ listingId: LA, name: "Sam Seller", email: "sam.sms@example.test", phone: "+13055550199", message: "Still available?", consent: sub(true) }))
    const pat = (lm.tables.contacts ?? []).find((x) => x.email === "pat.svc@example.test")
    const sam = (lm.tables.contacts ?? []).find((x) => x.email === "sam.sms@example.test")
    check("T48 POSITIVE (driven) the listing door captures the person WITH the phone they typed (service box only)", (svcOnly.r as any)?.success === true && !!pat && !!pat.phone, { r: svcOnly.r, threw: svcOnly.threw })
    const decision = async (cid: string | undefined, channel: string) => (cid && typeof rcc.readPromotionalContactDecision === "function" ? await quiet(() => rcc.readPromotionalContactDecision(lm, { brokerageId: B1, contactId: cid, channel, purpose: "market_updates", promotional: true })) : null)
    const patSms = await decision(pat?.id, "sms"), patVoice = await decision(pat?.id, "voice")
    check("T48 NEGATIVE that phone number is NOT permission for a promotional text or call — no marketing consent was invented from it",
      !!patSms && patSms.allowed === false && !!patVoice && patVoice.allowed === false && !(lm.tables.contact_consent_events ?? []).some((e) => e.contact_id === pat?.id && (e.purposes ?? []).some((p: string) => /market|promot/i.test(p))), { patSms, patVoice })
    // contacts.tcpa_consent is set by the SERVICE box's phone grant (captureConsentedContact: any given phone-family grant) — so the
    // ONE gate must refuse a promotional text on the purpose, not on that flag. Driven through enforceTCPACompliance itself.
    const gateMod = await tryLoad("lib/communication/tcpa-gate.ts")
    // A fresh DNC verdict and a valid phone on both (so the gate reaches CONSENT, never the provider scrub — which refuses here).
    for (const c of [pat, sam]) if (c) Object.assign(c, { dnc_status: false, dnc_verified_at: new Date(NOW - DAY).toISOString(), phone_status: "valid", phone_validated_at: new Date(NOW - DAY).toISOString(), sms_opt_out: false, opt_out_channels: [] })
    const campaignText = (c: Row) => drive(() => gateMod.enforceTCPACompliance({ channel: "sms", phone: c.phone, contactId: c.id, brokerageId: B1, channelPurpose: "campaign" }))
    const patGate = pat ? await campaignText(pat) : null
    const samGate = sam ? await campaignText(sam) : null
    check("T48 NEGATIVE (driven, the ONE TCPA gate) a campaign text to that phone is REFUSED on its purpose — the service box's phone flag is not marketing permission",
      (patGate?.r as any)?.allowed === false && /purpose_not_covered|no_consent/.test(String((patGate?.r as any)?.blockReason)), { r: patGate?.r, threw: patGate?.threw, flag: pat?.tcpa_consent })
    check("T48 POSITIVE CONTROL the same gate lets a campaign text reach the person who ticked the text box (or holds it only for quiet hours)",
      (samGate?.r as any)?.allowed === true || (samGate?.r as any)?.blockReason === "quiet_hours", { r: samGate?.r, threw: samGate?.threw })
    const samSms = await decision(sam?.id, "sms")
    check("T48 POSITIVE CONTROL a person who ticked the separate, unchecked text box may receive a promotional text (the gate is the box, not the phone)", !!samSms && samSms.allowed === true, { samSms, threw: withSms.threw })
  }

  // ═══ T52 · OPERATOR vs RECIPIENT ═══════════════════════════════════════════════════════════════════════════════════════════
  section("T52  cloned voice — the operator's consent never stands in for the recipient's (the ONE TCPA gate, driven)")
  {
    const rcc = await tryLoad("lib/kernel/compliance/require-contact-consent.ts")
    const gate = await tryLoad("lib/communication/tcpa-gate.ts")
    const C_SVC = id(), C_VOICE = id(), AGENT_USER = id()
    const mem = memSupabase({
      brokerages: [{ id: B1, name: BRAND }], contacts: [contactRow(C_SVC, B1), contactRow(C_VOICE, B1)], contact_consent_events: [], privacy_acceptances: [],
      outbound_message_compliance_log: [], leads: [], platform_contract_templates: [],
      // the OPERATOR (the agent whose voice is cloned) consented to the clone — this is not the recipient's consent
      agent_voice_consents: [{ id: id(), brokerage_id: B1, user_id: AGENT_USER, consent_given: true, consented_at: new Date(NOW - 2 * DAY).toISOString(), revoked_at: null }],
    }, { uuidIds: true, stampCreatedAt: true })
    G.__E1.mem = mem
    const persist = async (cid: string, door: string, marketing: Record<string, boolean>) => {
      const wording = cc.consentComponentWording({ door, brandName: BRAND })
      const s = cc.consentSubmissionFor({ serviceDelivery: true, marketing: { email: false, sms: false, voice: false, direct_mail: false, ...marketing } }, { door, brandName: BRAND })
      for (const g of cc.consentGrantsFor(s, wording, { email: true, phone: true }).filter((x: any) => x.given)) {
        await quiet(() => rcc.persistContactConsent({ brokerageId: B1, contactId: cid, consentText: g.text, consentSource: door, consented: true, channel: g.family, stampPartyColumns: false, client: mem,
          scope: { textVersion: g.textVersion, purposes: g.purposes, channels: g.channels, idempotencyKey: `${door}:${cid}:${g.family}:${g.slot}` } }))
      }
    }
    await persist(C_SVC, "home_value", { sms: true })
    await persist(C_VOICE, "qr_landing", { sms: true, voice: true })
    const notConsentBlocked = (res: any) => !!res && (res.allowed === true || res.blockReason === "quiet_hours")
    const ai = await drive(() => gate.enforceTCPACompliance({ channel: "call", phone: PHONE, contactId: C_SVC, brokerageId: B1, artificialVoice: true }))
    check("T52 NEGATIVE with the OPERATOR's voice-clone consent on file, an AI-voice call to a recipient whose own consent names no artificial voice is REFUSED", (ai.r as any)?.allowed === false && (ai.r as any)?.blockReason === "no_consent", ai)
    const human = await drive(() => gate.enforceTCPACompliance({ channel: "call", phone: PHONE, contactId: C_SVC, brokerageId: B1 }))
    check("T52 POSITIVE CONTROL the same recipient may be called by a person — the refusal is about the artificial voice", notConsentBlocked(human.r), human)
    const aiOk = await drive(() => gate.enforceTCPACompliance({ channel: "call", phone: PHONE, contactId: C_VOICE, brokerageId: B1, channelPurpose: "campaign", artificialVoice: true }))
    check("T52 POSITIVE CONTROL a recipient who ticked the phone-call box (its words name an artificial voice) is not refused for consent", notConsentBlocked(aiOk.r), aiOk)
    const owner = store.find((e) => e.consentKind === "voice_clone_owner")
    const recipient = store.find((e) => e.consentKind === "marketing_call_tcpa")
    check("T52 POSITIVE the two permissions are two different wordings in the ONE store — the voice owner's and the recipient's — never one", !!owner && !!recipient && owner.key !== recipient.key)
    check("T52 POSITIVE the AI call stack declares artificial voice at the recipient's gate, and the voice owner's consent lives in its OWN store (agent_voice_consents, one reader)",
      /artificialVoice:\s*true/.test(code("lib/voice/outbound-call-gates.ts")) && /\.from\("agent_voice_consents"\)/.test(code("lib/did/voice-consent.ts")) && !/agent_voice_consents/.test(code("lib/communication/tcpa-gate.ts")))
  }

  // ═══ T46 · THE OPT-OUT OF SALE / SHARING REACHES THE AD AUDIENCE ═══════════════════════════════════════════════════════════
  section("T46  an opt-out of sale / sharing (a fulfilled request, or GPC at the form) stops ad-audience uploads — fail closed")
  {
    const ae = await tryLoad("lib/ads/audience-eligibility.ts")
    const vir = await tryLoad("lib/lead-intelligence/visitor-identity-resolver.ts")
    const eligible = typeof ae.isAudienceUploadEligible === "function" ? ae.isAudienceUploadEligible : () => true
    const clean = { nurture_status: "active", tcpa_consent: true, dnc_status: false, email_opt_out: false, email_unsubscribed: false, sms_opt_out: false, sms_unsubscribed: false, phone_opt_out: false }
    check("T46 POSITIVE CONTROL a reachable contact with no opt-out (empty list, or no value) may be shared with an ad platform", eligible({ ...clean, opt_out_channels: [] }) === true && eligible({ ...clean, opt_out_channels: null }) === true)
    check("T46 NEGATIVE the recorded opt-out-of-sale marker blocks the upload — even for a contact still reachable by email and text", eligible({ ...clean, opt_out_channels: ["website_tracking"] }) === false && eligible({ ...clean, opt_out_channels: ["all"] }) === false)
    check("T46 NEGATIVE an opt-out value that is not a list is unreadable → not shared (fail closed)", eligible({ ...clean, opt_out_channels: "website_tracking" }) === false && eligible({ ...clean, opt_out_channels: { website_tracking: true } }) === false)
    const leadGate = typeof ae.hasAudienceShareOptOut === "function" ? ae.hasAudienceShareOptOut : null
    check("T46 NEGATIVE a LEAD row is judged too: the marker (or an unreadable value) refuses it, a clean lead passes",
      !!leadGate && leadGate({ opt_out_channels: ["website_tracking"] }) && leadGate({ opt_out_channels: "x" }) && !leadGate({ opt_out_channels: [] }) && !leadGate({}))
    const runner = code("app/api/cron/audience-sync-runner/route.ts")
    check("T46 POSITIVE the upload runner reads the leads' opt-out column and refuses an opted-out lead row before hashing it (not only contact rows)",
      /from\("leads"\)\.select\("[^"]*\bopt_out_channels\b[^"]*"\)/.test(runner) && /r\.contact_id \? !isAudienceUploadEligible\(src\) : hasAudienceShareOptOut\(src\)/.test(runner))

    // the ONE recorder, driven — the same marker the DSAR fulfillment and the GPC capture write
    const rec = vir.recordRecognitionOptOut
    const C1 = id(), C2 = id(), L1 = id()
    const seedRec = () => ({ contacts: [{ id: C1, brokerage_id: B1, opt_out_channels: ["email"] }, { id: C2, brokerage_id: B2, opt_out_channels: [] }], leads: [{ id: L1, brokerage_id: B1, opt_out_channels: null }] })
    const mRec = memSupabase(seedRec(), { uuidIds: true })
    const r1 = typeof rec === "function" ? await quiet(() => rec(mRec, { brokerageId: B1, contactIds: [C1, C2], leadIds: [L1] })) : null
    const rowAt = (t: string, rid: string) => (mRec.tables[t] ?? []).find((x) => x.id === rid) ?? {}
    check("T46 POSITIVE the recorder appends the marker to the contact AND the lead in the session's tenant, keeping what was there",
      r1?.ok === true && r1.recorded === 2 && JSON.stringify(rowAt("contacts", C1).opt_out_channels) === JSON.stringify(["email", "website_tracking"]) && JSON.stringify(rowAt("leads", L1).opt_out_channels) === JSON.stringify(["website_tracking"]), r1)
    check("T46 NEGATIVE another tenant's contact named in the same call is never written (while this tenant's were)", r1?.ok === true && JSON.stringify(rowAt("contacts", C2).opt_out_channels) === "[]")
    const r2 = typeof rec === "function" ? await quiet(() => rec(mRec, { brokerageId: B1, contactIds: [C1], leadIds: [L1] })) : null
    check("T46 POSITIVE recording twice adds no second marker (idempotent)", r2?.ok === true && (rowAt("contacts", C1).opt_out_channels as string[]).filter((c) => c === "website_tracking").length === 1)
    const refused = memSupabase(seedRec(), { uuidIds: true, refuse: { contacts: "permission denied for table contacts" } })
    const r3 = typeof rec === "function" ? await quiet(() => rec(refused, { brokerageId: B1, contactIds: [C1], leadIds: [] })) : null
    check("T46 NEGATIVE a refused write is reported as NOT recorded (never a quiet success)", r3?.ok === false && /contacts/.test(String(r3?.error)), r3)
    check("T46 POSITIVE the opt-out fulfillment still records it through the ONE recorder (revokeVisitorIdentity → recordRecognitionOptOut)",
      /export async function revokeVisitorIdentity[\s\S]*?recordRecognitionOptOut\(client,/.test(code("lib/lead-intelligence/visitor-identity-resolver.ts")))

    // GPC at the form, DRIVEN through the listing door: the captured contact carries the marker, and the audience gate refuses it
    const LA = id(), AG = id()
    const lw = memSupabase({
      brokerages: [{ id: B1, name: BRAND }], agents: [{ id: AG, brokerage_id: B1, first_name: "Ann", last_name: "Agent", user_id: null, is_active: true, team_id: null }],
      listings: [{ id: LA, brokerage_id: B1, agent_id: AG, status: "active", deleted_at: null, address: "1 Harbor Way" }],
      contacts: [], leads: [], contact_consent_events: [], listing_inquiries: [], people: [], person_identities: [], lifecycle_events: [],
      agent_action_ledger: [], notifications: [], users: [], brokerage_brand_settings: [], privacy_acceptances: [], self_heal_events: [],
    }, { uuidIds: true, stampCreatedAt: true })
    G.__E1.mem = lw
    const statuses = await tryLoad("lib/listings/listing-status-sync.ts")
    if (typeof statuses.publiclyVisibleListingStatuses === "function") lw.tables.listings[0].status = statuses.publiclyVisibleListingStatuses()[0] ?? "active"
    const ll = await tryLoad("app/actions/listing-landing.ts")
    const sub = cc.consentSubmissionFor?.({ serviceDelivery: true, marketing: { email: true, sms: false, voice: false, direct_mail: false } }, { door: "listing_inquiry", brandName: BRAND })
    G.__E1.gpc = true
    const underGpc = await drive(() => ll.submitListingInquiry({ listingId: LA, name: "Gia Private", email: "gia.gpc@example.test", phone: "+13055550111", message: "Still available?", consent: sub }))
    G.__E1.gpc = false
    const noGpc = await drive(() => ll.submitListingInquiry({ listingId: LA, name: "Noah Open", email: "noah.open@example.test", phone: "+13055550112", message: "Still available?", consent: sub }))
    const gia = (lw.tables.contacts ?? []).find((x) => x.email === "gia.gpc@example.test")
    const noah = (lw.tables.contacts ?? []).find((x) => x.email === "noah.open@example.test")
    const marked = (c: Row | undefined) => Array.isArray(c?.opt_out_channels) && (c!.opt_out_channels as string[]).includes("website_tracking")
    check("T46 NEGATIVE (driven) a form sent from a browser with Global Privacy Control records the opt-out of sale / sharing on the new contact, and the audience gate refuses it",
      (underGpc.r as any)?.success === true && marked(gia) && eligible({ ...clean, ...gia }) === false, { r: underGpc.r, threw: underGpc.threw, oc: gia?.opt_out_channels })
    check("T46 POSITIVE CONTROL the same form with no signal records no opt-out — and the same contact without the marker would be shareable (the marker is the cause)",
      (noGpc.r as any)?.success === true && !!noah && !marked(noah) && !!gia && eligible({ ...clean, ...gia, opt_out_channels: [] }) === true, { r: noGpc.r, oc: noah?.opt_out_channels })
  }

  // ═══ T46 · THE PASTED PIXEL'S SESSION ID EXPIRES ═══════════════════════════════════════════════════════════════════════════
  section("T46  the pasted pixel's `_vip` id is redrawn after SITE_VISITOR_ID_MAX_AGE_DAYS — its own three lines, executed")
  {
    const page = raw("app/dashboard/admin/visitor-tracking/page.tsx")
    const maxDays = cc.SITE_VISITOR_ID_MAX_AGE_DAYS
    const m = page.match(/\n\s*(var n=Date\.now\(\),L=\$\{SITE_VISITOR_ID_MAX_AGE_DAYS\}\*864e5[^\n]*\n[^\n]*\n\s*localStorage\.setItem\('_vip'[^\n]*)/)
    const lines = m ? m[1].replace("${SITE_VISITOR_ID_MAX_AGE_DAYS}", String(maxDays)) : ""
    check("T46 POSITIVE the window is ONE named constant (90 days, an engineering default pending counsel) interpolated into the snippet",
      maxDays === 90 && /import \{ SITE_VISITOR_ID_MAX_AGE_DAYS \} from "@\/lib\/kernel\/compliance\/consent-component"/.test(code("app/dashboard/admin/visitor-tracking/page.tsx")) && lines.length > 0)
    const runSnippet = (src: string, stored: string | null, nowMs: number) => {
      const store = new Map<string, string>(stored === null ? [] : [["_vip", stored]])
      const ls = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => { store.set(k, String(v)) } }
      const FakeDate = { now: () => nowMs }
      try {
        // The repository's OWN snippet lines (read from page.tsx above, never outside input), run in an isolated context that holds
        // only the stand-in storage, a fixed clock and Math — so no product global and no real clock can leak in.
        const sandbox: Record<string, unknown> = { localStorage: ls, Date: FakeDate, Math, parseInt }
        runInNewContext(`${src}\n;__sent = s;`, sandbox, { timeout: 1000 })
        const out = String(sandbox.__sent ?? "")
        return { sent: out, stored: store.get("_vip") ?? null, err: null as string | null }
      } catch (e) { return { sent: "", stored: null, err: String((e as Error)?.message ?? e) } }
    }
    const T0 = 1_800_000_000_000
    const enc = (ms: number) => ms.toString(36)
    const fresh = runSnippet(lines, `keepme.${enc(T0 - 10 * DAY)}`, T0)
    check("T46 POSITIVE CONTROL an id drawn 10 days ago is KEPT, and only the id part is sent", fresh.sent === "keepme" && fresh.stored === `keepme.${enc(T0 - 10 * DAY)}`, fresh)
    const old = runSnippet(lines, `oldone.${enc(T0 - 91 * DAY)}`, T0)
    check("T46 NEGATIVE an id older than the window is REDRAWN (a new id, stamped now)", !!old.sent && old.sent !== "oldone" && old.stored === `${old.sent}.${enc(T0)}`, old)
    const legacy = runSnippet(lines, "undatedlegacyid", T0)
    check("T46 NEGATIVE an undated id (every copy stored before this change) is REDRAWN — never kept forever", !!legacy.sent && legacy.sent !== "undatedlegacyid" && legacy.stored === `${legacy.sent}.${enc(T0)}`, legacy)
    const future = runSnippet(lines, `future.${enc(T0 + DAY)}`, T0)
    const none = runSnippet(lines, null, T0)
    check("T46 NEGATIVE a future-dated id is REDRAWN; an empty store mints one stamped now", !!future.sent && future.sent !== "future" && !!none.sent && none.stored === `${none.sent}.${enc(T0)}`, { future, none })
    const forever = "var s=localStorage.getItem('_vip')||Math.random().toString(36).slice(2);localStorage.setItem('_vip',s);"
    check("T46 POSITIVE CONTROL the harness sees the defect it was written for: a keep-forever snippet keeps a 91-day-old id", runSnippet(forever, `oldone.${enc(T0 - 91 * DAY)}`, T0).sent === `oldone.${enc(T0 - 91 * DAY)}`)
    check("T46 NEGATIVE the snippet still writes no cookie (first-party storage on the installer's site only)", lines.length > 0 && !/document\.cookie/.test(page.slice(page.indexOf("const snippet"), page.indexOf("</script>", page.indexOf("const snippet")))))
  }

  // ═══ T46 · THE CHAT SAYS IT IS AUTOMATED ═══════════════════════════════════════════════════════════════════════════════════
  section("T46  disclosures — both chat widgets say, under their header, that an automated assistant answers")
  {
    const entry = store.find((e) => e.key === "ai_chat_assistant_disclosure")
    check("T46 POSITIVE the notice is ONE versioned draft in the store: automated, uses AI, not a person, can be wrong", !!entry && /automated assistant/.test(entry.template) && /uses AI/.test(entry.template) && /not a person/.test(entry.template) && entry.status === "draft_requires_approval", entry?.template)
    const cb = await tryLoad("app/components/forms/ConsentBoxes.tsx")
    const notice = await renderHtml(cb, "AutomatedAssistantNotice", { brandName: BRAND })
    check("T46 POSITIVE rendered: the notice names the brokerage, carries its wording key and version, and shows the held label while it is a draft",
      /automated assistant for Harbor Realty that uses AI/.test(notice.html) && /data-consent-wording="ai_chat_assistant_disclosure"/.test(notice.html) && /data-consent-version="ai-chat-disclosure-2026-12-04\.draft"/.test(notice.html) && /HELD FOR OWNER/.test(notice.html) && /role="note"/.test(notice.html), notice.err ?? notice.html)
    const widget = code("app/widget/[brokerageSlug]/widget-chat-client.tsx")
    const embed = code("app/embed/[publicId]/embed-widget.tsx")
    const noticeAfterHeader = (src: string, closeRe: RegExp, endRe: RegExp) => {
      const heads = [...src.matchAll(closeRe)].map((x) => x.index ?? 0)
      return heads.length > 0 && heads.every((at) => { const tail = src.slice(at); const end = tail.search(endRe); return end >= 0 && /\{assistantNotice\}|<AutomatedAssistantNotice\b/.test(tail.slice(0, end + 400)) })
    }
    check("T46 POSITIVE the brokerage chat widget renders the notice right under its header (the header shows the assistant's chosen name and picture)",
      /<AutomatedAssistantNotice brandName=\{config\.brokerageName\}/.test(widget) && /<\/header>\s*(?:\{\s*\}\s*)?<AutomatedAssistantNotice\b/.test(widget))
    const embedHeads = (embed.match(/aria-label="Close"/g) ?? []).length
    check(`T46 POSITIVE every one of the embed widget's ${embedHeads} headers (live face, backup face, both text fail-overs) is followed by the notice`,
      embedHeads >= 4 && noticeAfterHeader(embed, /aria-label="Close"/g, /<\/div>/) && /const assistantNotice = <AutomatedAssistantNotice brandName=\{props\.consentBrandName \?\? label\}/.test(embed))
    check("T46 POSITIVE CONTROL the header finder flags a planted header with no notice", !noticeAfterHeader(`<div><button aria-label="Close">x</button></div>\n<div className="video" />`, /aria-label="Close"/g, /<\/div>/))
  }

  // ═══ G159-14 (RESUME 2026-12-07) · THE OWNER'S FORM RULES ═════════════════════════════════════════════════════════════════
  // "phone number on a form adds another check box … that they agree to get … and for the … to call, text, e-mail". A phone number
  // is never consent; each marketing permission is its own optional, unticked box; the legacy Boolean authorizes nothing by itself;
  // a cookie choice is not phone permission; an opt-out binds every sender; the controller is named. Owner canaries 55, 56, 57.
  const g14Cb = await tryLoad("app/components/forms/ConsentBoxes.tsx")
  const g14Rcc = await tryLoad("lib/kernel/compliance/require-contact-consent.ts")
  const g14Gate = await tryLoad("lib/communication/tcpa-gate.ts")
  const g14Ll = await tryLoad("app/actions/listing-landing.ts")
  const g14Sup = await tryLoad("lib/kernel/compliance/check-suppression.ts")
  const notConsentBlocked = (res: any) => !!res && (res.allowed === true || res.blockReason === "quiet_hours")
  const MARKETING_PURPOSES: string[] = Array.isArray(cc.CONSENT_MARKETING_PURPOSES) ? [...cc.CONSENT_MARKETING_PURPOSES] : ["real_estate_services", "market_updates", "listing_alerts"]
  const isMarketingRow = (e: Row) => e.consented === true && (e.purposes ?? []).some((p: string) => MARKETING_PURPOSES.includes(p))
  const subFor = (m: Record<string, boolean>) => cc.consentSubmissionFor?.({ serviceDelivery: true, marketing: { email: false, sms: false, voice: false, direct_mail: false, ...m } }, { door: "listing_inquiry", brandName: BRAND })
  const freshen = (c: Row | undefined) => { if (c) Object.assign(c, { dnc_status: false, dnc_verified_at: new Date(NOW - DAY).toISOString(), phone_status: "valid", phone_validated_at: new Date(NOW - DAY).toISOString(), sms_opt_out: false, opt_out_channels: [] }) }
  /** The real listing door (app/actions/listing-landing.ts submitListingInquiry) on a fresh in-memory tenant. */
  const listingDoor = async () => {
    const LA = id(), AG = id()
    const mem = memSupabase({
      brokerages: [{ id: B1, name: BRAND }], agents: [{ id: AG, brokerage_id: B1, first_name: "Ann", last_name: "Agent", user_id: null, is_active: true, team_id: null }],
      listings: [{ id: LA, brokerage_id: B1, agent_id: AG, status: "active", deleted_at: null, address: "1 Harbor Way" }],
      contacts: [], leads: [], contact_consent_events: [], listing_inquiries: [], people: [], person_identities: [], lifecycle_events: [], outbound_message_compliance_log: [],
      agent_action_ledger: [], notifications: [], users: [], brokerage_brand_settings: [], privacy_acceptances: [], self_heal_events: [], platform_contract_templates: [],
    }, { uuidIds: true, stampCreatedAt: true })
    const statuses = await tryLoad("lib/listings/listing-status-sync.ts")
    if (typeof statuses.publiclyVisibleListingStatuses === "function") mem.tables.listings[0].status = statuses.publiclyVisibleListingStatuses()[0] ?? "active"
    G.__E1.mem = mem
    return { mem, LA }
  }
  const inquire = (LA: string, who: string, phone: string, marketing: Record<string, boolean>) =>
    drive(() => g14Ll.submitListingInquiry({ listingId: LA, name: `${who} Person`, email: `${who.toLowerCase()}@example.test`, phone, message: "Is it still available?", consent: subFor(marketing) }))
  const contactBy = (mem: MemClient, who: string) => (mem.tables.contacts ?? []).find((x) => x.email === `${who.toLowerCase()}@example.test`)
  const consentRowsOf = (mem: MemClient, cid: string | undefined) => (mem.tables.contact_consent_events ?? []).filter((e) => !!cid && e.contact_id === cid)
  const campaignTextTo = (c: Row) => drive(() => g14Gate.enforceTCPACompliance({ channel: "sms", phone: c.phone, contactId: c.id, brokerageId: B1, channelPurpose: "campaign" }))
  // WAVE 159 ROUND Y (Y9): which boxes the form renders is DERIVED from the component — c15:2026-12-09 (owner ruling Q4, addendum
  // §4) renders Box A (service messages), Box B (marketing calls and texts, ONE box) and the marketing-email choice; earlier versions
  // rendered separate text, call and email boxes. The rule (separate, unchecked, optional, labelled) is the same; the ids follow.
  const TWO_BOX = typeof cc.consentComponentWording === "function" && cc.consentComponentWording({ door: "listing_inquiry", brandName: BRAND }).boxA != null
  const MKT_IDS = TWO_BOX ? ["consent-box-a", "consent-box-b", "consent-marketing-email"] : ["consent-sms", "consent-voice", "consent-email"]
  /** The person's tick of the TEXT permission: Box B (calls and texts together) under the two boxes; the text box before. */
  const TEXT_TICK: Record<string, boolean> = TWO_BOX ? { sms: true, voice: true } : { sms: true }
  const inputTag = (h: string, cid: string) => h.match(new RegExp(`<input[^>]*\\bid="${cid}"[^>]*>`))?.[0] ?? ""
  const labelled = (h: string, cid: string) => new RegExp(`<label[^>]*\\bfor="${cid}"`).test(h)

  section("G159-14 / canary 55  a phone number never consents — text, call and e-mail marketing are SEPARATE, UNCHECKED, optional boxes, each stored with its wording version, time, source and the number it covers")
  {
    const r0 = await renderHtml(g14Cb, "ConsentBoxes", { door: "listing_inquiry", brandName: BRAND, value: cc.EMPTY_CONSENT_VALUE, onChange: () => {} })
    check(`C55 POSITIVE (rendered) ${TWO_BOX ? "Box A (service messages), Box B (marketing calls and texts) and marketing e-mail" : "text, call and e-mail marketing"} are three separate native checkboxes, each with its own label`,
      MKT_IDS.every((x) => /type="checkbox"/.test(inputTag(r0.html, x)) && labelled(r0.html, x)), r0.err ?? MKT_IDS.map((x) => inputTag(r0.html, x)))
    const forced = (h: string) => MKT_IDS.filter((x) => inputTag(h, x) === "" || /\schecked(=""|\s|\/|>)/.test(inputTag(h, x)) || /\srequired\b|aria-required/.test(inputTag(h, x)))
    check("C55 NEGATIVE (rendered) no marketing box is pre-checked or required — declining is the starting state", forced(r0.html).length === 0, forced(r0.html))
    // Under the two boxes the telemarketing box is Box B (calls AND texts tick together); before, it was the call box alone.
    const planted = await renderHtml(g14Cb, "ConsentBoxes", { door: "listing_inquiry", brandName: BRAND, value: { serviceDelivery: false, marketing: { email: false, sms: TWO_BOX, voice: true, direct_mail: false } }, onChange: () => {} })
    const [callId, otherId] = TWO_BOX ? ["consent-box-b", "consent-box-a"] : ["consent-voice", "consent-sms"]
    check("C55 NEGATIVE CONTROL (pre-checked telemarketing box) the same finder flags a call box rendered pre-checked", forced(planted.html).includes(callId) && !forced(planted.html).includes(otherId), forced(planted.html))
    const ev = cc.EMPTY_CONSENT_VALUE
    check("C55 POSITIVE every form's starting value is the ONE frozen all-false value, and the hook starts from it",
      !!ev && Object.isFrozen(ev) && Object.isFrozen(ev.marketing) && ev.serviceDelivery === false && Object.values(ev.marketing).every((v) => v === false) && /useState<ConsentComponentValue>\(EMPTY_CONSENT_VALUE\)/.test(code("app/components/forms/ConsentBoxes.tsx")))

    // the census: no capture surface pre-checks a box, whether it uses the component or its own state
    const inv = await import(pathToFileURL(join(process.cwd(), "scripts/capture-surface-inventory.ts")).href)
    const surfaces = (inv.detectCaptureSurfaces(ROOT).found as Array<{ file: string }>).map((s) => s.file).filter((f) => f.endsWith(".tsx"))
    const PRECHECK = /defaultChecked(?!=\{\s*false\s*\})|checked=\{\s*true\s*\}|marketing:\s*\{[^}]*\b(?:email|sms|voice|direct_mail):\s*true/
    const trueConsentState = (s: string) => [...s.matchAll(/\[\s*(\w+)\s*,\s*\w+\s*\]\s*=\s*useState(?:<[^>]*>)?\(\s*true\s*\)/g)].map((m) => m[1]).filter((n) => /consent|tcpa|opt.?in|marketing|agree|sms|texts?$|calls?$/i.test(n))
    const offenders = surfaces.filter((f) => { const s = code(f); return PRECHECK.test(s) || trueConsentState(s).length > 0 })
    const withBoxes = surfaces.filter((f) => /<ConsentBoxes\b/.test(code(f))).length
    console.log(`  · pre-check census: ${surfaces.length} capture surfaces (.tsx) from the inventory, ${withBoxes} render the ONE component directly`)
    check(`C55 NEGATIVE no capture surface pre-checks a consent box (${surfaces.length} read, ${offenders.length} offending)`, surfaces.length >= 20 && offenders.length === 0, offenders)
    check("C55 POSITIVE CONTROL the census flags a planted defaultChecked, a planted ticked marketing value and a planted `useState(true)` consent — and passes a box bound to its state",
      PRECHECK.test(`<input type="checkbox" defaultChecked />`) && PRECHECK.test(`setValue({ serviceDelivery: true, marketing: { email: false, sms: true } })`) && trueConsentState(`const [smsConsent, setSmsConsent] = useState(true)`).length === 1 && !PRECHECK.test(`<input type="checkbox" checked={value.marketing.sms} />`) && trueConsentState(`const [open, setOpen] = useState(true)`).length === 0)

    // DRIVEN through the real listing door: declining every marketing box still submits; a ticked text box is its own row
    const { mem, LA } = await listingDoor()
    const declined = await inquire(LA, "Dee", "+13055550123", {})
    const ticked = await inquire(LA, "Tia", "(305) 555-0199", TEXT_TICK)
    const dee = contactBy(mem, "Dee"), tia = contactBy(mem, "Tia")
    check("C55 POSITIVE (driven) the form goes through when the person declines every marketing box — the inquiry is captured and NO marketing consent is written",
      (declined.r as any)?.success === true && !!dee && consentRowsOf(mem, dee.id).length > 0 && !consentRowsOf(mem, dee.id).some(isMarketingRow), { r: declined.r, threw: declined.threw, rows: consentRowsOf(mem, dee?.id).map((e) => e.purposes) })
    const smsRow = consentRowsOf(mem, tia?.id).find((e) => e.consented === true && e.evidence?.consent_box === "marketing_sms")
    check("C55 POSITIVE (driven) the ticked text box is stored as its OWN row: wording version, time, source, the number it covers, the text channel only, and words naming rates and STOP",
      (ticked.r as any)?.success === true && !!smsRow && String(smsRow.consent_text_version ?? "").startsWith(String(cc.CONSENT_COMPONENT_VERSION)) && !!(smsRow.captured_at ?? smsRow.created_at) && !!smsRow.consent_source
        && smsRow.evidence?.phone_covered === "3055550199" && JSON.stringify(smsRow.channels) === JSON.stringify(["sms"]) && /data rates/i.test(String(smsRow.consent_text)) && /STOP/.test(String(smsRow.consent_text)),
      { threw: ticked.threw, smsRow })
    if (!TWO_BOX) check("C55 NEGATIVE (driven) the call box left unticked wrote no call-marketing consent — one tick is one permission", !!tia && !consentRowsOf(mem, tia.id).some((e) => e.consented === true && e.evidence?.consent_box === "marketing_voice"))
    else {
      // Two boxes: Box B is ONE permission for calls AND texts. A submission ticking texts without calls is a state that box cannot
      // produce (a forged body) — it writes NEITHER (consent is never inferred from half a box).
      const half = await inquire(LA, "Hal", "+13055550188", { sms: true })
      const hal = contactBy(mem, "Hal")
      check("C55 NEGATIVE (driven) a half-ticked Box B (texts without calls — no page produces it) writes no call or text marketing consent; the inquiry itself still goes through",
        (half.r as any)?.success === true && !!hal && !consentRowsOf(mem, hal.id).some((e) => e.consented === true && /^marketing_(sms|voice)$/.test(String(e.evidence?.consent_box))), consentRowsOf(mem, hal?.id).map((e) => [e.evidence?.consent_box, e.consented]))
      check("C55 POSITIVE CONTROL (driven) the whole Box B writes the call row beside the text row — the finder above sees a call-marketing row when there is one",
        !!tia && consentRowsOf(mem, tia.id).some((e) => e.consented === true && e.evidence?.consent_box === "marketing_voice"))
    }

    // the wording: the text box carries every element the owner named; the call box's gap has its held replacement in the ONE store
    const w = cc.consentComponentWording({ door: "listing_inquiry", brandName: BRAND })
    check("C55 POSITIVE the text box names the sender, the purpose, automated technology, message and data rates, frequency and STOP",
      w.marketing.sms.includes(BRAND) && (TWO_BOX ? /real estate services/ : /new listings/).test(w.marketing.sms) && /automated/.test(w.marketing.sms) && /data rates/.test(w.marketing.sms) && /frequency/.test(w.marketing.sms) && /STOP/.test(w.marketing.sms))
    const callElements = (t: string) => /call/i.test(t) && /artificial or prerecorded voice/.test(t) && /frequency/i.test(t) && /rates/i.test(t) && /STOP/.test(t) && /withdraw/i.test(t)
    const pewc = store.find((e) => e.key === "tcpa_express_written_consent")
    check("C55 POSITIVE the call-marketing wording names automated or artificial voice, frequency, rates and STOP / withdrawal — in the live box or in the replacement the owner is asked to approve",
      callElements(w.marketing.voice) || (!!pewc && String(pewc.template).includes("{brand}") && callElements(String(pewc.template))), pewc?.version)
    if (!callElements(w.marketing.voice)) console.log(`  · OWNER-HELD: the live call box (${cc.CONSENT_COMPONENT_VERSION}) names the sender, the purpose and automated or prerecorded calls, but not a frequency or how to stop calls; its replacement (tcpa_express_written_consent ${pewc?.version}) waits for the owner's approval.`)
    const svcNext = typeof cc.renderSiteWording === "function" ? cc.renderSiteWording("c15_service_notice_next", { brandName: BRAND }) : null
    check("C55 POSITIVE the replacement for the required service box is a NOTICE with no box: a phone number signs the person up for no automated call, text or marketing — only the separate optional boxes do",
      !!svcNext && /does not sign you up for automated or prerecorded calls or texts, or for marketing/.test(svcNext.text) && /separate boxes below/.test(svcNext.text) && /optional/.test(svcNext.text), svcNext?.text)
    if (/email, phone call or text message/.test(w.serviceDelivery)) console.log(`  · OWNER-HELD: the live service box (${cc.CONSENT_COMPONENT_VERSION}) is REQUIRED and names email, phone call and text in one sentence — the bundled shape the owner forbids. It stays until the owner approves c15_service_notice_next (above) and a C15 version bump swaps the box for the notice.`)
  }

  section("G159-14 follow-up (owner ruling, addendum §J)  C15 c15:2026-12-07: the required box is a NOTICE, each automated-contact box names frequency, rates, stop and 'not a condition', and the old version stays readable")
  {
    const OLD = "c15:2026-11-01"
    const now = cc.consentComponentWording({ door: "listing_inquiry", brandName: BRAND })
    const old = cc.consentComponentWording({ door: "listing_inquiry", brandName: BRAND, version: OLD })
    check("C15 POSITIVE the version is bumped, and the earlier version still renders its exact words for the receipts stored under it",
      cc.CONSENT_COMPONENT_VERSION !== OLD && now.version === cc.CONSENT_COMPONENT_VERSION && old.version === OLD
        && old.serviceDelivery === `Yes, ${BRAND} may contact me about the property I asked about by email, phone call or text message at the details I provided.`
        && old.marketing.voice === `By phone call: ${BRAND} may call me about market updates, new listings and offers to help me buy, sell or own a home, including calls using automated technology or a prerecorded voice.`,
      { now: now.version, old: old.version })
    const oldSub = { c15: true, version: OLD, door: "listing_inquiry", rendered_brand: BRAND, service_delivery: true, marketing: { email: false, sms: true, voice: false, direct_mail: false }, offered: ["email", "sms", "voice"] }
    const parsedOld = cc.parseConsentSubmission(oldSub)
    check("C15 POSITIVE a page open across the bump is still recorded, under the words THAT page showed (nobody is asked again)", parsedOld?.version === OLD && parsedOld?.marketing?.sms === true, parsedOld)
    check("C15 NEGATIVE an unknown version is no consent at all (never guessed onto the current words)", cc.parseConsentSubmission({ ...oldSub, version: "c15:1999-01-01" }) === null)

    const r = await renderHtml(g14Cb, "ConsentBoxes", { door: "listing_inquiry", brandName: BRAND, value: cc.EMPTY_CONSENT_VALUE, onChange: () => {} })
    const serviceBox = (h: string) => /<input[^>]*\bid="consent-service"/.test(h) || /aria-required="true"/.test(h)
    check("C15 POSITIVE (rendered) the service line is a NOTICE with no box: no required checkbox, the notice text shown with the held label",
      !serviceBox(r.html) && r.html.includes(`data-consent-service-notice="${cc.CONSENT_COMPONENT_VERSION}"`) && r.html.includes(`${BRAND} will reply about your request`) && r.html.includes(String(cc.CONSENT_WORDING_HELD_LABEL)), r.err ?? r.html.slice(0, 600))
    check("C15 POSITIVE CONTROL the same finder flags the c15:2026-11-01 required box", serviceBox(`<label for="consent-service"><input id="consent-service" type="checkbox" aria-required="true"/></label>`))
    const sub = cc.consentSubmissionFor(cc.EMPTY_CONSENT_VALUE, { door: "listing_inquiry", brandName: BRAND })
    check("C15 POSITIVE nothing ticked is a complete submission: the request is recorded, every marketing box is false",
      sub.version === cc.CONSENT_COMPONENT_VERSION && sub.service_delivery === true && Object.values(sub.marketing).every((v) => v === false))

    // "Not a condition": c15:2026-12-07 said "not a condition of any purchase or service"; the owner's c15:2026-12-09 Box B says
    // "My consent is not required to purchase a property or receive services" (addendum §4) — the same rule in the owner's words.
    const automated = (t: string) => ({ frequency: /frequency varies/i.test(t), rates: /data rates may apply/i.test(t), stop: /STOP/.test(t), notCondition: /not a condition of any purchase or service|consent is not required to (?:purchase|buy)/i.test(t), sender: t.includes(BRAND) })
    const allOf = (o: Record<string, boolean>) => Object.values(o).every(Boolean)
    check("C15 POSITIVE (rendered) the text box names the sender, frequency, message and data rates, STOP and 'not a condition'", allOf(automated(now.marketing.sms)) && r.html.includes(now.marketing.sms.replace(/&/g, "&amp;")), automated(now.marketing.sms))
    // The artificial / AI voice: c15:2026-12-07 "an artificial or prerecorded voice, which can include an AI-generated voice" with a
    // withdrawal sentence; c15:2026-12-09 Box B "artificial, prerecorded or AI-generated voices" with "Reply STOP to opt out".
    const aiVoice = (t: string) => (/artificial or prerecorded voice/.test(t) && /AI-generated voice/.test(t) && /withdraw/.test(t)) || (/artificial, prerecorded or AI-generated voices/.test(t) && /STOP to opt out/.test(t))
    check("C15 POSITIVE (rendered) the call box names the sender, an artificial or AI voice, frequency, rates, how to stop and 'not a condition'",
      allOf(automated(now.marketing.voice)) && aiVoice(now.marketing.voice) && r.html.includes(now.marketing.voice.replace(/'/g, "&#x27;")), automated(now.marketing.voice))
    check("C15 POSITIVE CONTROL the element finder flags the c15:2026-11-01 call box, which named no frequency and no way to stop", !allOf(automated(old.marketing.voice)), automated(old.marketing.voice))

    // DRIVEN through the listing door: the notice records the reply about the request — never automated texts or AI calls
    const { mem, LA } = await listingDoor()
    const nia = await inquire(LA, "Nia", "+13055550144", {})
    const tex = await inquire(LA, "Tex", "+13055550155", { sms: true, voice: true })
    const niaC = contactBy(mem, "Nia"), texC = contactBy(mem, "Tex")
    const niaService = consentRowsOf(mem, niaC?.id).filter((e) => e.evidence?.consent_box === "service_delivery")
    check("C15 POSITIVE (driven) with nothing ticked the request goes through; the service record names the notice's version and covers email and a call back — no texts",
      (nia.r as any)?.success === true && niaService.length === 2 && niaService.every((e) => String(e.consent_text_version).startsWith(`${cc.CONSENT_COMPONENT_VERSION}:`))
        && niaService.some((e) => JSON.stringify(e.channels) === JSON.stringify(["voice"])) && !niaService.some((e) => (e.channels ?? []).includes("sms")),
      { r: nia.r, threw: nia.threw, rows: niaService.map((e) => ({ v: e.consent_text_version, ch: e.channels })) })
    const followText = (c: Row | undefined) => drive(() => g14Gate.enforceTCPACompliance({ channel: "sms", phone: c?.phone, contactId: c?.id, brokerageId: B1, channelPurpose: "followup" }))
    const aiCall = (c: Row | undefined) => drive(() => g14Gate.enforceTCPACompliance({ channel: "call", phone: c?.phone, contactId: c?.id, brokerageId: B1, artificialVoice: true }))
    freshen(niaC); freshen(texC)
    const nT = await followText(niaC), tT = await followText(texC)
    check("C15 NEGATIVE (driven) a phone number under the notice is no permission for an automated text: the follow-up text is refused 'no_evidence'",
      (nT.r as any)?.allowed === false && (nT.r as any)?.blockReason === "no_consent", nT.r ?? nT.threw)
    check("C15 POSITIVE CONTROL the same follow-up text to the person who ticked the text box passes consent", notConsentBlocked(tT.r), tT.r ?? tT.threw)
    const nA = await aiCall(niaC), tA = await aiCall(texC)
    check("C15 NEGATIVE (driven) the notice's call-back record never covers an AI voice: an artificial-voice call is refused",
      (nA.r as any)?.allowed === false && (nA.r as any)?.blockReason === "no_consent", nA.r ?? nA.threw)
    check("C15 POSITIVE CONTROL an AI call to the person who ticked the call box (which names an artificial voice) passes consent", notConsentBlocked(tA.r), tA.r ?? tA.threw)
  }

  section("G159-14 follow-up item 3 (addendum §J)  every sender and planner that trusted contacts.tcpa_consent alone now reads the evidence-backed answer — driven, providers SIMULATED and counted")
  {
    const { mem, LA } = await listingDoor()
    await inquire(LA, "Nia", "+13055550144", {})
    await inquire(LA, "Tex", "+13055550155", { sms: true, voice: true })
    const fay = contactRow(id(), B1, { phone: "+13055550166", email: "fay@example.test", first_name: "Fay", state: "FL" })
    mem.tables.contacts.push(fay)
    const nia = contactBy(mem, "Nia"), tex = contactBy(mem, "Tex")
    // Since wave 159 lane ZA2 (P4) the door no longer stamps the legacy flag from the reply notice alone — held here, and then the
    // flag is PLANTED true as a pre-ZA2 legacy row (OC-C56) carries it, so the reader below is still judged against a true flag.
    const niaDoorFlag = nia?.tcpa_consent
    check("I3 POSITIVE (ZA2 P4) the notice alone no longer stamps the legacy flag: the door leaves Nia's contacts.tcpa_consent false", niaDoorFlag === false, { flag: niaDoorFlag })
    if (nia) nia.tcpa_consent = true
    freshen(nia); freshen(tex); freshen(fay)
    const sends = () => (G.__E1.smsSends ?? []).length
    const rcc = await tryLoad("lib/kernel/compliance/require-contact-consent.ts")
    const ev = async (c: Row | undefined) => (await drive(() => rcc.phoneConsentEvidenceFor(mem, { brokerageId: B1, contactId: c?.id, phone: c?.phone ?? null }))).r
    const [evFay, evNia, evTex] = [await ev(fay), await ev(nia), await ev(tex)]
    check("I3 NEGATIVE (driven) flag true + no consent record → the evidence-backed answer is NO for texts and for an automated call", fay.tcpa_consent === true && evFay?.sms === false && evFay?.voice === false, evFay)
    check("I3 NEGATIVE (driven) flag true (a legacy row) + only the notice's call-back record → NO automated text, NO automated call", nia?.tcpa_consent === true && evNia?.sms === false && evNia?.voice === false, { flag: nia?.tcpa_consent, evNia })
    check("I3 POSITIVE CONTROL the person who ticked the text and call boxes → YES for both", evTex?.sms === true && evTex?.voice === true, evTex)

    // ── the pure planners: each is handed the flag alone (refused) and then the evidence (allowed) ──
    const flagged: Row = { phone: "+13055550166", email: "fay@example.test", tcpa_consent: true, isa_reengage_allowed: true, preferred_channel: "sms" }
    const evidenced: Row = { ...flagged, phone_consent_evidence: { sms: true, voice: true } }
    const ccp = await tryLoad("lib/ai-isa/contact-channel-policy.ts")
    check("I3 NEGATIVE (driven) contact-channel-policy.ts:28/46 — flag alone: the SMS preference falls to email and no AI call / voice drop is reachable",
      ccp.resolveContactChannel?.(flagged) === "email" && ccp.voiceReachable?.(flagged) === false, { ch: ccp.resolveContactChannel?.(flagged), v: ccp.voiceReachable?.(flagged), err: ccp.__err })
    check("I3 POSITIVE CONTROL contact-channel-policy — with the evidence: SMS, and the line is voice-reachable", ccp.resolveContactChannel?.(evidenced) === "sms" && ccp.voiceReachable?.(evidenced) === true)
    const nbt = await tryLoad("lib/ai-isa/next-best-touch.ts")
    const pFlag: string[] = nbt.permittedContactChannels?.(flagged) ?? ["?"], pEv: string[] = nbt.permittedContactChannels?.(evidenced) ?? []
    check("I3 NEGATIVE (driven) next-best-touch.ts:54 — flag alone permits no sms / phone / voicedrop", !["sms", "phone", "voicedrop"].some((c) => pFlag.includes(c)), { pFlag, err: nbt.__err })
    check("I3 POSITIVE CONTROL next-best-touch — with the evidence: sms, phone and voicedrop", ["sms", "phone", "voicedrop"].every((c) => pEv.includes(c)), pEv)
    const rap = await tryLoad("lib/reputation/review-ask-policy.ts")
    check("I3 NEGATIVE (driven) review-ask-policy.ts:202 — flag alone: the review ask never rides SMS", rap.chooseReviewChannel?.(flagged) !== "sms" && typeof rap.chooseReviewChannel === "function", rap.chooseReviewChannel?.(flagged) ?? rap.__err)
    check("I3 POSITIVE CONTROL review-ask-policy — with the evidence: SMS", rap.chooseReviewChannel?.(evidenced) === "sms")
    const vdb = await tryLoad("lib/ai-isa/voice-dial-batch.ts")
    check("I3 NEGATIVE (driven) voice-dial-batch.ts:36 — flag alone: no AI ISA call", vdb.eligibleForIsaCall?.(flagged)?.allowed === false, vdb.eligibleForIsaCall?.(flagged) ?? vdb.__err)
    check("I3 POSITIVE CONTROL voice-dial-batch — with the evidence: eligible", vdb.eligibleForIsaCall?.(evidenced)?.allowed === true, vdb.eligibleForIsaCall?.(evidenced))
    const stl = await tryLoad("lib/ai-isa/speed-to-lead-policy.ts")
    const ft = (consent: Row) => stl.firstTouchDecision?.({ kind: "contact", now: new Date(NOW), createdAt: new Date(NOW - 3_600_000), assignedAt: new Date(NOW - 3_600_000), firstTouchedAt: null, consent: { ...consent, preferred_channel: "phone" } })
    check("I3 NEGATIVE (driven) speed-to-lead-policy.ts:137/141 — flag alone: the first touch is neither a call nor a text", !!ft(flagged) && !["phone", "sms"].includes(ft(flagged)?.channel), ft(flagged) ?? stl.__err)
    check("I3 POSITIVE CONTROL speed-to-lead-policy — with the evidence: the first touch is a call", ft(evidenced)?.channel === "phone", ft(evidenced))
    const ccg = await tryLoad("lib/compliance/contact-channel-gate.ts")
    check("I3 NEGATIVE (driven) contact-channel-gate.ts:59/69 — flag alone: SMS and voice drop are refused", ccg.canDispatchToContact?.(flagged, "sms")?.allowed === false && ccg.canDispatchToContact?.(flagged, "voice_drop")?.allowed === false, ccg.canDispatchToContact?.(flagged, "sms") ?? ccg.__err)
    check("I3 POSITIVE CONTROL contact-channel-gate — with the evidence: both allowed", ccg.canDispatchToContact?.(evidenced, "sms")?.allowed === true && ccg.canDispatchToContact?.(evidenced, "voice_drop")?.allowed === true)

    // ── the async planner and the two gates, on the in-memory client ──
    const arb = await tryLoad("lib/ai-isa/followup-arbiter.ts")
    const lawFay = (await drive(() => arb.lawfulChannelsForContact(mem, { brokerageId: B1, contactId: fay.id }))).r as any
    const lawTex = (await drive(() => arb.lawfulChannelsForContact(mem, { brokerageId: B1, contactId: tex?.id }))).r as any
    check("I3 NEGATIVE (driven) followup-arbiter.ts:254/273 — flag alone: sms, AI phone and voice drop are not lawful",
      lawFay?.ok === true && !["sms", "phone", "voice_drop"].some((c) => lawFay.lawful.has(c)), lawFay ? { ok: lawFay.ok, lawful: [...(lawFay.lawful ?? [])], reason: lawFay.reason } : arb.__err)
    check("I3 POSITIVE CONTROL followup-arbiter — the person who ticked the boxes: sms and phone are lawful", lawTex?.ok === true && lawTex.lawful.has("sms") && lawTex.lawful.has("phone"), lawTex ? [...(lawTex.lawful ?? [])] : null)
    const cmc = await tryLoad("lib/kernel/communication-compliance.ts")
    const master = async (c: Row | undefined) => (await drive(() => cmc.evaluateOutboundCompliance({ contact: c, channel: "sms", content: "Hello from Harbor Realty", actorContext: { brokerageId: B1, actorType: "agent" } }))).r as any
    const mFay = await master(fay), mTex = await master(tex)
    const noTcpa = (r: any) => (r?.violations ?? []).some((v: any) => v.code === "no_tcpa_consent")
    check("I3 NEGATIVE (driven) communication-compliance.ts:204 (the master gate) — flag alone: refused no_tcpa_consent", mFay?.allowed === false && noTcpa(mFay), mFay ?? cmc.__err)
    check("I3 POSITIVE CONTROL the master gate — the person who ticked the text box carries no TCPA violation", !!mTex && !noTcpa(mTex), mTex?.violations)
    const kad = await tryLoad("lib/kernel/adapters/compliance.ts")
    const content = async (c: Row | undefined) => (await drive(() => kad.evaluateKernelOutbound({ actorContext: { userId: id(), role: "agent", brokerageId: B1 }, messageType: "sms", content: "Hello from Harbor Realty", contact: { id: c?.id, phone: c?.phone, tcpa_consent: true } }, { client: mem }))).r as any
    const kFay = await content(fay), kTex = await content(tex)
    const tcpaV = (r: any) => (r?.violations ?? []).some((v: string) => /^TCPA:/.test(v))
    check("I3 NEGATIVE (driven) kernel/compliance.ts (the content gate, via adapters/compliance.ts) — flag alone: refused on TCPA", kFay?.allowed === false && tcpaV(kFay), kFay ?? kad.__err)
    check("I3 POSITIVE CONTROL the content gate — the person who ticked the text box carries no TCPA violation", !!kTex && !tcpaV(kTex), kTex?.violations)
    const adSrc = code("lib/kernel/adapters/compliance.ts")
    const failOpen = (s: string) => /tcpa_consent:\s*contact\?\.tcpa_consent\s*\?\?\s*true/.test(s)
    check("I3 NEGATIVE adapters/compliance.ts:108 — a contact that names no consent defaults to NONE (the fail-open `?? true` is gone)", !failOpen(adSrc) && /tcpa_consent:\s*contact\?\.tcpa_consent\s*\?\?\s*false/.test(adSrc))
    check("I3 POSITIVE CONTROL the finder flags the old fail-open default", failOpen("tcpa_consent: contact?.tcpa_consent ?? true,"))

    // ── the senders: refused → nothing reaches a provider (every SMS adapter is SIMULATED and counted) ──
    const msg = await tryLoad("lib/providers/messaging/index.ts")
    const s0 = sends()
    const sF = (await drive(() => msg.sendSMS({ to: fay.phone, message: "Hello", contactId: fay.id, brokerageId: B1 }))).r as any
    check("I3 NEGATIVE (driven) messaging sendSMS (the path communication.service.tsx:80 takes) — flag alone: blocked no_consent, 0 SMS sent", sF?.blocked === true && sF?.blockReason === "no_consent" && sends() === s0, { sF, sent: sends() - s0, err: msg.__err })
    const sC = (await drive(() => msg.sendSMS({ to: tex?.phone, message: "Hello", contactId: tex?.id, brokerageId: B1, channelPurpose: "campaign" }))).r as any
    check("I3 POSITIVE CONTROL sendSMS — the person who ticked the text box passes consent (a campaign included: channelPurpose now reaches the gate)", !!sC && (sC.blocked !== true || sC.blockReason === "quiet_hours"), sC)
    // A receipt stored under c15:2026-11-01, whose required service box covered texts about the request: a follow-up text rests on
    // it, a campaign text does not — and the gate can only tell the two apart if the caller's purpose reaches it.
    await drive(() => g14Ll.submitListingInquiry({ listingId: LA, name: "Olga Person", email: "olga@example.test", phone: "+13055550188", message: "Is it still available?",
      consent: { c15: true, version: "c15:2026-11-01", door: "listing_inquiry", rendered_brand: BRAND, service_delivery: true, marketing: { email: false, sms: false, voice: false, direct_mail: false }, offered: ["email", "sms", "voice"] } }))
    const olga = contactBy(mem, "Olga"); freshen(olga)
    const o0 = sends()
    const oC = (await drive(() => msg.sendSMS({ to: olga?.phone, message: "Hello", contactId: olga?.id, brokerageId: B1, channelPurpose: "campaign" }))).r as any
    check("I3 NEGATIVE (driven) sendSMS channelPurpose 'campaign' (messaging/index.ts:103) — the old service box's record does not cover a campaign: blocked no_consent, 0 SMS sent",
      oC?.blocked === true && oC?.blockReason === "no_consent" && sends() === o0, { oC, sent: sends() - o0, rows: consentRowsOf(mem, olga?.id).map((e) => e.channels) })
    const oF = (await drive(() => msg.sendSMS({ to: olga?.phone, message: "Hello", contactId: olga?.id, brokerageId: B1 }))).r as any
    check("I3 POSITIVE CONTROL the same record still carries a follow-up text about the request (no purpose stated → not a campaign)", !!oF && (oF.blocked !== true || oF.blockReason === "quiet_hours"), oF)
    const sd = await tryLoad("lib/showings/dispatchers.ts")
    const showCtx = (p: string) => ({ stop: { id: id(), property_address: "1 Harbor Way", city: "Miami", state: "FL", zip: "33101", listing_agent_name: "Lee Lister", listing_agent_phone: p, listing_agent_email: null, listing_agent_company: null, suggested_time: "14:00", suggested_duration_minutes: 30 },
      tour: { id: id(), tour_date: "2030-01-15", start_time: "14:00" }, buyerAgent: { fullName: "Ann Agent", phone: null, email: null, licenseNumber: null, brokerageName: BRAND }, buyer: { firstName: "Pat", lastName: "Buyer", isVerified: true } })
    const tw = { accountSid: "AC-simulated", authToken: "simulated", fromNumber: "+13055550100" }
    const b0 = sends()
    const bad = (await drive(() => sd.dispatchViaSms(showCtx("55501"), tw))).r as any
    const gateLog = (phone: string) => (mem.tables.outbound_message_compliance_log ?? []).filter((r) => r.phone === phone)
    check("I3 NEGATIVE (driven) showings/dispatchers.ts:223 — the automated showing text now meets the ONE gate first: an invalid number is refused by the gate, 0 SMS sent",
      bad?.sent === false && sends() === b0 && gateLog("55501").some((r) => r.block_reason === "missing_phone"), { bad, sent: sends() - b0, err: sd.__err })
    const good = "+13055550177"
    const cq = await tryLoad("lib/communication/call-compliance.ts")
    // WORDING MOVED (wave 160 NAT): state calling hours narrow CALLS; a text is judged on the federal 8am-9pm window, and the
    // dispatcher asks as a text. The control asks both at 8:30pm Eastern, where a Florida call is closed and a text is not.
    const qhOpen = cq.checkQuietHours?.(good, new Date(), {}, "sms", { marketing: false })?.allowed === true
    const lateFl = new Date("2026-06-10T00:30:00Z")
    // RULE MOVED BY THE OWNER (text-hours, 2026-12-31): the dispatcher's text is transactional and keeps the federal window; a
    // marketing text at that hour is held like the call.
    check("I3 CONTROL at 8:30pm Eastern on a Florida number the transaction text is open; the call and the marketing text are not", cq.checkQuietHours?.(good, lateFl, {}, "sms", { marketing: false })?.allowed === true && cq.checkQuietHours?.(good, lateFl, {}, "call")?.allowed === false && cq.checkQuietHours?.(good, lateFl, {}, "sms")?.allowed === false)
    const g0 = sends()
    await drive(() => sd.dispatchViaSms(showCtx(good), tw))
    check(`I3 POSITIVE CONTROL showings — a valid number is decided by the gate: ${qhOpen ? "sent (1 SIMULATED send)" : "inside quiet hours, refused for quiet_hours only"}`,
      qhOpen ? sends() === g0 + 1 && gateLog(good).some((r) => r.decision === "allowed") : sends() === g0 && gateLog(good).some((r) => r.block_reason === "quiet_hours"), { sent: sends() - g0, log: gateLog(good) })

    // ── the remaining sites, read from comment-stripped source: each reads the evidence-backed answer ──
    const EVIDENCE = /phoneConsentEvidenced\(|phoneConsentEvidenceFor\(|attachVoiceEvidence\(/
    const SITES: Array<[string, RegExp]> = [
      ["lib/campaign-sequences/step-executor.ts", EVIDENCE], ["app/actions/ai-isa/engage-contact.ts", EVIDENCE], ["app/actions/ai-communication-hub.ts", EVIDENCE],
      ["app/actions/inbox.ts", EVIDENCE], ["lib/predictive-listing/auto-send.ts", EVIDENCE], ["lib/ai-reply-coach/reply-draft-core.ts", EVIDENCE],
      ["lib/enrichment/customer-360.ts", EVIDENCE], ["lib/reputation/review-ask.ts", EVIDENCE], ["lib/ai-isa/speed-to-lead.ts", EVIDENCE],
      ["lib/agents/agent-client-messages.ts", EVIDENCE], ["lib/ai-isa/voice-dial-batch.ts", EVIDENCE], ["lib/agents/education-delivery-producer.ts", EVIDENCE],
      ["lib/kernel/ai-isa.ts", /channelRefusalForRecipient\(\{ contactId: null, leadId \}, "voice"\)/],
      ["lib/voicedrop/orchestrate-voicedrop-send.ts", /enforceTCPACompliance\(\{[\s\S]{0,600}channelPurpose: "campaign"[\s\S]{0,200}artificialVoice: true/],
      ["lib/providers/dispatch.ts", /messagingSendSMS\(\{[\s\S]{0,1200}channelPurpose: params\.transactional === true \? null : smsChannelPurpose\(params\)/],
    ]
    const missing = SITES.filter(([f, re]) => !re.test(code(f))).map(([f]) => f)
    check(`I3 POSITIVE the ${SITES.length} remaining sites each read the evidence-backed answer (comment-stripped source; driven above where a seam exists)`, missing.length === 0, missing)
    check("I3 POSITIVE CONTROL the finder does not accept a site that reads only the flag", !EVIDENCE.test(stripComments("if (!contact.tcpa_consent) return 'email' // phoneConsentEvidenced( is named only in this comment")))
  }

  // ═══ FOLLOW-UP 3 · THE FOUR SCREENS ════════════════════════════════════════════════════════════════════════════════════════
  // Failing closed is right for a SEND; on a DISPLAY it is a false statement. Each screen now reads the person's text consent through
  // the ONE survivor reader (phoneConsentEvidenceFor) in its own tenant, and an unread record is a third state said in words.
  // Every person below carries the legacy flag; only the RECORD behind it differs. None has an e-mail, so the only way to reach them
  // is a text and each screen's answer IS the text answer. Providers SIMULATED; nothing is sent.
  section("FOLLOW-UP 3  four screens (disclosure ledger, dry-run cockpit, follow-up moments, listing lifecycle) — a text consent record shows text allowed, the flag alone shows not allowed, an unread record says \"consent not loaded\", another tenant's record is never read")
  {
    const { mem, LA } = await listingDoor()
    await inquire(LA, "Tex", "+13055550211", TEXT_TICK)
    await inquire(LA, "Ola", "+13055550222", TEXT_TICK)
    await inquire(LA, "Ivy", "+13055550233", TEXT_TICK)
    const tex = contactBy(mem, "Tex"), ola = contactBy(mem, "Ola"), ivy = contactBy(mem, "Ivy")
    const fay = contactRow(id(), B1, { phone: "+13055550244", first_name: "Fay", state: "FL" })
    const stu = contactRow(id(), B1, { phone: "+13055550266", first_name: "Stu", state: "FL", sms_opt_out: true })
    const zed = contactRow(id(), B2, { phone: "+13055550255", first_name: "Zed", last_name: "Elsewhere", state: "FL" })
    mem.tables.contacts.push(fay, stu, zed)
    const people = [tex, ola, ivy, fay, stu, zed].filter(Boolean) as Row[]
    for (const c of people) { freshen(c); Object.assign(c, { tcpa_consent: true, email: null, preferred_channel: null, sms_unsubscribed: false }) }
    stu.sms_opt_out = true // a DEFINITE refusal, kept beside the third state
    // OLA: the very record Ivy has, stamped to ANOTHER tenant (B2). Ivy is the positive control beside her.
    for (const e of consentRowsOf(mem, ola?.id)) e.brokerage_id = B2
    for (const p of (mem.tables.privacy_acceptances ?? []).filter((p) => p.contact_id === ola?.id)) p.brokerage_id = B2
    const UNREAD_MSG = "permission denied for table contact_consent_events"
    const unreadWorld = (src: MemClient) => Object.assign(memSupabase(src.tables, { refuse: { contact_consent_events: UNREAD_MSG }, uuidIds: true, stampCreatedAt: true }), { auth: (src as any).auth })
    const NOT_LOADED = /consent not loaded/i
    const rcc3 = await tryLoad("lib/kernel/compliance/require-contact-consent.ts")
    const evOf = async (client: MemClient, c: Row | undefined) => (await drive(() => rcc3.phoneConsentEvidenceFor(client, { brokerageId: B1, contactId: c?.id }))).r as any
    const evTex = await evOf(mem, tex), evOla = await evOf(mem, ola), evIvy = await evOf(mem, ivy), evFay = await evOf(mem, fay)
    check("FU3 READER (the ONE survivor) Tex and Ivy have a text record, Fay has the flag only, Ola's record is another tenant's — read in this tenant",
      evTex?.sms === true && evIvy?.sms === true && evFay?.sms === false && evOla?.sms === false, { evTex, evIvy, evFay, evOla, err: rcc3.__err })
    const evUnread = await evOf(unreadWorld(mem), tex)
    check("FU3 READER THIRD STATE an unreadable record answers loaded:false (a send refuses; a screen says so) — POSITIVE CONTROL loaded:true on a readable one",
      evUnread?.loaded === false && evUnread?.sms === false && evTex?.loaded === true, { evUnread, evTex })

    // ── 1. THE AI DISCLOSURE LEDGER (lib/compliance/ai-disclosure-ledger.ts generateAiDisclosureLedger, the page and the CSV) ──
    const ledgerMod = await tryLoad("lib/compliance/ai-disclosure-ledger.ts")
    const sinceIso = new Date(NOW - 2 * DAY).toISOString()
    mem.tables.agent_client_messages = people.map((c) => ({
      id: id(), brokerage_id: B1, agent_kind: "lifetime_relationship", audience: "buyer", channel: "sms", recipient_contact_id: c.id, subject: null, status: "sent",
      proposed_at: new Date(NOW - 3_600_000).toISOString(), approved_by: id(), approved_at: new Date(NOW - 3_000_000).toISOString(), sent_at: new Date(NOW - 2_000_000).toISOString(),
    }))
    const runLedger = async (client: MemClient) => (await drive(() => ledgerMod.generateAiDisclosureLedger({ brokerageId: B1, sinceIso }, client))).r as any
    const entryOf = (l: any, c: Row | undefined) => (l?.entries ?? []).find((e: any) => e.recipientContactId === c?.id)
    const L = await runLedger(mem)
    check("FU3 LEDGER POSITIVE (red at the previous code: \"suppressed\") a person WITH a text consent record shows text allowed",
      entryOf(L, tex)?.channelAllowedNow === true && entryOf(L, tex)?.consentNotLoaded === false, entryOf(L, tex) ?? ledgerMod.__err)
    check("FU3 LEDGER NEGATIVE the legacy flag alone shows not allowed (\"suppressed\"), with the flag-alone reason",
      entryOf(L, fay)?.channelAllowedNow === false && /flag alone/.test(String(entryOf(L, fay)?.suppressionReason)) && entryOf(L, fay)?.consentNotLoaded === false, entryOf(L, fay))
    check("FU3 LEDGER NEGATIVE another tenant's record is not read — the record stamped to B2 shows not allowed; POSITIVE CONTROL the same record in this tenant shows allowed",
      entryOf(L, ola)?.channelAllowedNow === false && entryOf(L, ivy)?.channelAllowedNow === true, { ola: entryOf(L, ola), ivy: entryOf(L, ivy) })
    check("FU3 LEDGER NEGATIVE a message pointing at ANOTHER tenant's contact never reads that contact (no name, no consent snapshot)",
      !!entryOf(L, zed) && entryOf(L, zed).recipientName === null && entryOf(L, zed).channelAllowedNow === null, entryOf(L, zed))
    const LU = await runLedger(unreadWorld(mem))
    check("FU3 LEDGER THIRD STATE an unreadable consent record reads \"consent not loaded\" — neither allowed nor suppressed",
      entryOf(LU, tex)?.consentNotLoaded === true && entryOf(LU, tex)?.channelAllowedNow === null && NOT_LOADED.test(String(entryOf(LU, tex)?.suppressionReason)), entryOf(LU, tex))
    check("FU3 LEDGER CONTROL a DEFINITE refusal is still a refusal on that same unread run (Stu opted out of texts: suppressed, never \"not loaded\")",
      entryOf(LU, stu)?.channelAllowedNow === false && entryOf(LU, stu)?.consentNotLoaded === false && !NOT_LOADED.test(String(entryOf(LU, stu)?.suppressionReason)), entryOf(LU, stu))
    const PAGE_RE = /consentNotLoaded\s*\?[^:]{0,160}consent not loaded/
    const pageSrc = code("app/dashboard/admin/compliance/ai-disclosures/page.tsx"), csvSrc = code("app/api/admin/compliance/ai-disclosures/export/route.ts")
    check("FU3 LEDGER the page and the CSV export render the third state in words (comment-stripped source)", PAGE_RE.test(pageSrc) && PAGE_RE.test(csvSrc), { page: PAGE_RE.test(pageSrc), csv: PAGE_RE.test(csvSrc) })
    check("FU3 LEDGER POSITIVE CONTROL the finder rejects a cell that knows only allowed / suppressed", !PAGE_RE.test(`e.channelAllowedNow === null ? "n/a" : e.channelAllowedNow ? "allowed" : "suppressed"`))

    // ── 2. THE DRY-RUN COCKPIT (lib/intelligence/dry-run-cockpit-runner.ts getPlannedDay → the steer-my-day headline) ──
    const runner = await tryLoad("lib/intelligence/dry-run-cockpit-runner.ts")
    const steer = await tryLoad("lib/intelligence/steer-my-day.ts")
    const SEQ = id()
    mem.tables.campaign_sequences = [{ id: SEQ, brokerage_id: B1, name: "Past-client check-in" }]
    mem.tables.campaign_sequence_steps = [{ id: id(), sequence_id: SEQ, step_number: 1, channel: "sms", is_active: true, ab_variant: null }]
    mem.tables.sequence_enrollments = people.map((c, i) => ({ id: id(), brokerage_id: B1, sequence_id: SEQ, contact_id: c.id, current_step: 0, next_step_at: new Date(NOW + (i + 1) * 60_000).toISOString(), status: "active", ab_variant: null }))
    const planDay = async (client: MemClient) => (await drive(() => runner.getPlannedDay(client, B1, 24))).r as any
    const touchOf = (p: any, c: Row | undefined) => (p?.touches ?? []).find((t: any) => t.contactId === c?.id)
    const P = await planDay(mem)
    check("FU3 COCKPIT POSITIVE (red at the previous code: \"held by the gates\") a person WITH a text consent record previews as a send",
      touchOf(P, tex)?.willSend === true && touchOf(P, tex)?.consentNotLoaded === false, touchOf(P, tex) ?? runner.__err)
    check("FU3 COCKPIT NEGATIVE the legacy flag alone previews as held, with the flag-alone reason",
      touchOf(P, fay)?.willSend === false && /flag alone/.test(String(touchOf(P, fay)?.gate)) && touchOf(P, fay)?.consentNotLoaded === false, touchOf(P, fay))
    check("FU3 COCKPIT NEGATIVE another tenant's record is not read (Ola held); POSITIVE CONTROL the same record in this tenant sends (Ivy)",
      touchOf(P, ola)?.willSend === false && touchOf(P, ivy)?.willSend === true, { ola: touchOf(P, ola), ivy: touchOf(P, ivy) })
    check("FU3 COCKPIT NEGATIVE an enrollment pointing at ANOTHER tenant's contact never reads it — no name, nothing claimed about its consent",
      !!touchOf(P, zed) && touchOf(P, zed).contactName === null && touchOf(P, zed).willSend === false && touchOf(P, zed).consentNotLoaded === true, touchOf(P, zed))
    const PU = await planDay(unreadWorld(mem))
    check("FU3 COCKPIT THIRD STATE an unreadable record previews as \"consent not loaded\" and is counted on its own — not in \"held by the gates\"",
      touchOf(PU, tex)?.consentNotLoaded === true && touchOf(PU, tex)?.willSend === false && NOT_LOADED.test(String(touchOf(PU, tex)?.gate))
        && typeof PU?.notLoaded === "number" && PU.notLoaded >= 1 && PU.blocked + PU.notLoaded + PU.willSend === PU.total && touchOf(PU, stu)?.consentNotLoaded === false,
      { tex: touchOf(PU, tex), stu: touchOf(PU, stu), totals: PU && { total: PU.total, willSend: PU.willSend, blocked: PU.blocked, notLoaded: PU.notLoaded } })
    const head = steer.assembleSteerMyDay?.({ healthRanked: [], plannedDay: PU })?.headline ?? ""
    check("FU3 COCKPIT the steer-my-day headline says it in words (\"N consent not loaded\") beside \"held by the gates\"",
      new RegExp(`${PU?.notLoaded} consent not loaded`).test(head) && (PU?.blocked > 0 ? new RegExp(`${PU.blocked} held by the gates`).test(head) : true), head)

    // ── 3. FOLLOW-UP MOMENTS (lib/sphere/followup-moments.ts conductDueFollowUpMomentsAllTenants — the real conductor) ──
    const moments = await tryLoad("lib/sphere/followup-moments.ts")
    const AG = mem.tables.agents[0].id, TX = id()
    const smsOut: Row[] = []
    const lifetimeInput = {
      now: new Date(NOW), subject: "contact", nba: { memoryFacts: [], intent: { score: 40, trend: "stable", velocityPerDay: 0, accelerationPerDay2: 0, confidence: "high", independentSources: 3, momentumRank: 40, evidence: [] } },
      person: { contactType: "lifetime_customer", persona: null, hasAssignedAgent: true }, behavior: { touchpoints7d: 0, lastTouchpointChannel: null, portalEducationViews: 0 },
      transaction: null, education: null, fatigue: { riskLevel: null }, policy: { complianceHardFlag: false, allowedChannels: ["email", "sms"], autoSendAllowed: true, videoAllowed: true },
    }
    const momentDeps = {
      now: () => new Date(NOW),
      loadInputs: async () => ({ ok: true as const, input: lifetimeInput }),
      decide: async () => ({ optionId: "communication", channel: "sms", waitHours: null, rationale: "Six months in the home — a short note fits.", evidence: ["relationship", "history"], confidence: 0.8 }),
      record: { ledger: async (_c: unknown, run: () => Promise<unknown>) => run(), emit: async () => ({ inserted: true }), delegate: async () => ({ ok: true, delegation: { id: "d1" } }) },
      message: async () => ({ subject: "Six months in", body: "Hi — six months in the house already. Anything you need?", generated: true }),
      dispatchEmail: async () => ({ success: false, error: "SIMULATED — no e-mail is expected here" }),
      dispatchSms: async (p: Row) => { smsOut.push(p); return { success: true, messageId: `sim-${smsOut.length}` } },
      emit: async () => ({}),
    }
    const momentWorld = (client: MemClient, c: Row) => {
      Object.assign(client.tables, {
        brokerage_settings: [{ id: id(), brokerage_id: B1, settings: {} }], messages: [], activities: [],
        transactions: [{ id: TX, brokerage_id: B1, agent_id: AG, status: "closed", close_date: new Date(NOW - 400 * DAY).toISOString().slice(0, 10), deal_type: "buyer", contact_id: c.id, buyer_contact_id: c.id, seller_contact_id: null, property_address: "1 Harbor Way, Miami, FL 33101" }],
        lifetime_customer_touchpoints: [{ id: `tp-${c.id.slice(0, 8)}`, brokerage_id: B1, contact_id: c.id, agent_id: AG, touchpoint_type: "post_close_6_month", channel: "sms", scheduled_date: new Date(NOW - DAY).toISOString().slice(0, 10), status: "scheduled", related_transaction_id: TX, engagement_data: {} }],
        integration_credentials: [{ id: id(), brokerage_id: B1, provider_name: "twilio", is_active: true }],
        // FIXTURE MOVED (wave 160 LV-COMMS): the brokerage holds its own telephone line — a tenant's text never leaves from the
        // platform's number (control: "no tenant number to call from → refused", §F4 below).
        tenant_phone_numbers: [{ id: id(), brokerage_id: B1, scope_type: "brokerage", phone_number: "+13055550100", twilio_number_sid: "PN-sim-b1", agent_user_id: null, is_active: true }],
        platform_credentials: [{ id: id(), brokerage_id: B1, platform: "twilio_subaccount", account_id: "AC-sub-b1-simulated", access_token: "sub-token-b1-simulated", is_active: true },
          // FIXTURE MOVED (wave 160 LV-COMMS): its carrier registration is approved and that number is in the sender pool.
          { id: id(), brokerage_id: B1, platform: "twilio_a2p", config: { campaign_status: "VERIFIED", campaign_sid: "CM-sim", attached_number_sids: ["PN-sim-b1"] }, is_active: true }],
        subscriptions: [{ id: id(), brokerage_id: B1, status: "active", trial_end: null, created_at: new Date(NOW - 300 * DAY).toISOString(), updated_at: new Date(NOW - 300 * DAY).toISOString() }],
      })
      return client
    }
    // "unread": the record cannot be read at all. "transient": it is readable when the arbiter weighs the channels and refused when the
    // delivery asks (the refusal is switched on from inside the arbiter's decision) — the one path on which the delivery's own words
    // are what the person who picks the moment up reads.
    const conductFor = async (c: Row | undefined, mode: "readable" | "unread" | "transient" = "readable") => {
      const opts = { refuse: {} as Record<string, string>, uuidIds: true, stampCreatedAt: true }
      if (mode === "unread") opts.refuse.contact_consent_events = UNREAD_MSG
      const client = momentWorld(mode === "readable" ? mem : memSupabase(mem.tables, opts), c as Row)
      const deps = mode === "transient" ? { ...momentDeps, decide: async (...a: unknown[]) => { opts.refuse.contact_consent_events = UNREAD_MSG; return (momentDeps.decide as (...x: unknown[]) => Promise<unknown>)(...a) } } : momentDeps
      const before = smsOut.length
      const res = await drive(() => moments.conductDueFollowUpMomentsAllTenants(client, deps))
      const row = (client.tables.lifetime_customer_touchpoints ?? [])[0] ?? {}
      return { sent: smsOut.length - before, totals: (res.r as any)?.totals ?? null, threw: res.threw, status: row.status, trail: JSON.stringify((row.engagement_data as Row)?.followup ?? {}) }
    }
    const mTex = await conductFor(tex), mFay = await conductFor(fay), mOla = await conductFor(ola), mIvy = await conductFor(ivy)
    const mUnread = await conductFor(tex, "unread"), mTransient = await conductFor(tex, "transient")
    check("FU3 MOMENTS POSITIVE (red at the previous code: \"no usable, permitted channel\") a person WITH a text consent record gets the text",
      mTex.sent === 1 && mTex.status === "sent", mTex.threw ? { threw: mTex.threw, err: moments.__err } : mTex)
    check("FU3 MOMENTS NEGATIVE the legacy flag alone: no text goes, and the moment is not settled sent", mFay.sent === 0 && mFay.status !== "sent", mFay)
    check("FU3 MOMENTS NEGATIVE another tenant's record is not read (Ola: no text); POSITIVE CONTROL the same record in this tenant (Ivy: the text goes)",
      mOla.sent === 0 && mIvy.sent === 1, { ola: mOla, ivy: mIvy })
    check("FU3 MOMENTS THIRD STATE (unreadable throughout) no text, and nothing is claimed: the moment stays open for tomorrow with no \"no permitted channel\" verdict",
      mUnread.sent === 0 && mUnread.status === "scheduled" && !/permitted channel/.test(mUnread.trail) && (mUnread.totals?.retryingTomorrow ?? 0) === 1, mUnread)
    check("FU3 MOMENTS THIRD STATE (refused at delivery) no text, and the agent's hand-off reads \"consent not loaded\" — never \"no usable, permitted channel\"",
      mTransient.sent === 0 && NOT_LOADED.test(mTransient.trail) && !/no usable, permitted channel/.test(mTransient.trail), mTransient)

    // ── 4. THE LISTING LIFECYCLE review ask (lib/application/listing-lifecycle.ts sendReviewRequestService, the human "Send") ──
    const ll = await tryLoad("lib/application/listing-lifecycle.ts")
    const U_SESSION = id()
    mem.tables.users = [...(mem.tables.users ?? []), { id: U_SESSION, brokerage_id: B1, user_type: "agent", deleted_at: null }]
    Object.assign(mem, { auth: { getUser: async () => ({ data: { user: { id: U_SESSION } }, error: null }) } })
    const NO_CHANNEL = /no email or text-consented phone/
    const askReview = async (c: Row | undefined, unread = false) => {
      const client = unread ? unreadWorld(mem) : mem
      const rid = id()
      client.tables.review_requests = [...(client.tables.review_requests ?? []), { id: rid, brokerage_id: B1, contact_id: c?.id, agent_id: null, status: "draft", sent_at: null, review_url: "https://g.page/r/CabcdEfgh123/review", contact: { ...(c ?? {}) }, transaction: { address: "1 Harbor Way" } }]
      const prev = G.__E1.mem
      G.__E1.mem = client
      const sentBefore = (G.__E1.smsSends ?? []).length
      try {
        const res = await drive(() => atDaytime(() => ll.sendReviewRequestService(rid, "google")))
        // The text, once chosen, goes through the send gate to a provider adapter — every adapter is SIMULATED and counted here.
        const reachedAdapter = ((G.__E1.smsSends ?? []) as Row[]).slice(sentBefore).filter((s) => String(s.to ?? "").replace(/\D/g, "").endsWith(String(c?.phone ?? "").replace(/\D/g, "").slice(-10))).length
        return { error: String((res.r as any)?.error ?? ""), success: (res.r as any)?.success ?? null, threw: res.threw, reachedAdapter }
      } finally { G.__E1.mem = prev }
    }
    const rTex = await askReview(tex), rFay = await askReview(fay), rOla = await askReview(ola), rIvy = await askReview(ivy), rUnread = await askReview(tex, true)
    // Chosen = the ask went to the person's number at the (SIMULATED) provider, i.e. past the channel choice AND the send gate.
    const choseText = (r: { error: string; reachedAdapter: number }) => r.reachedAdapter === 1 && !NO_CHANNEL.test(r.error) && !NOT_LOADED.test(r.error)
    check("FU3 LIFECYCLE POSITIVE (red at the previous code: \"no email or text-consented phone\") a person WITH a text consent record is asked by text (the send gate decides from there)",
      choseText(rTex), rTex.threw ? { threw: rTex.threw, err: ll.__err } : rTex)
    check("FU3 LIFECYCLE NEGATIVE the legacy flag alone: \"no email or text-consented phone\", nothing reaches a provider", NO_CHANNEL.test(rFay.error) && rFay.reachedAdapter === 0, rFay)
    check("FU3 LIFECYCLE NEGATIVE another tenant's record is not read (Ola refused, 0 at a provider); POSITIVE CONTROL the same record in this tenant (Ivy asked by text)",
      NO_CHANNEL.test(rOla.error) && rOla.reachedAdapter === 0 && choseText(rIvy), { ola: rOla, ivy: rIvy })
    check("FU3 LIFECYCLE THIRD STATE an unreadable record: \"Consent not loaded: …\", never \"no text-consented phone\"; nothing reaches a provider",
      /^Consent not loaded:/.test(rUnread.error) && !NO_CHANNEL.test(rUnread.error) && rUnread.reachedAdapter === 0, rUnread)
    const pinnedHour = await atDaytime(() => Number(new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hour: "numeric", hour12: false }).format(new Date())))
    check("FU3 LIFECYCLE CLOCK the pinned instant is inside the Florida recipient's 8am-9pm window (a red above is the code, never the hour the chain ran) and the real clock is back after it",
      pinnedHour >= 8 && pinnedHour < 21 && globalThis.Date === REAL_DATE, { pinnedHour })

    // ── ITEM 3: the source-only sites that are ONE call from a driven test, now driven (the static list in I3 stays — never lowered) ──
    // customer-360 (the consent slice an agent reads on the person's page)
    const c360 = await tryLoad("lib/enrichment/customer-360.ts")
    const slice = async (c: Row | undefined) => (await drive(() => c360.customer360For(mem, B1, { type: "contact", id: String(c?.id) }, { slices: ["consent"], now: new Date(NOW) }))).r as any
    const sTex = await slice(tex), sFay = await slice(fay), sOla = await slice(ola), sIvy = await slice(ivy)
    const allowedOf = (s: any): string[] => (s?.ok === true ? s.view?.consent?.allowedChannels : null) ?? []
    check("ITEM3 customer-360.ts:460 (driven) a person WITH a text record shows sms among the allowed channels; the flag alone does not",
      allowedOf(sTex).includes("sms") && !allowedOf(sFay).includes("sms"), { tex: allowedOf(sTex), fay: allowedOf(sFay), ok: sTex?.ok, reason: sTex?.reason, err: c360.__err })
    check("ITEM3 customer-360 NEGATIVE another tenant's record is not read (Ola: no sms); POSITIVE CONTROL the same record in this tenant (Ivy: sms)",
      !allowedOf(sOla).includes("sms") && allowedOf(sIvy).includes("sms"), { ola: allowedOf(sOla), ivy: allowedOf(sIvy) })
    // the review ask at close (lib/reputation/review-ask.ts askForReviewAtClose — the cron's engine)
    const reviewAsk = await tryLoad("lib/reputation/review-ask.ts")
    const askSms: Row[] = []
    const askAtClose = async (c: Row | undefined) => {
      const TXR = id()
      Object.assign(mem.tables, {
        transactions: [{ id: TXR, brokerage_id: B1, agent_id: AG, status: "closed", close_date: new Date(NOW - 6 * DAY).toISOString().slice(0, 10), deal_type: "buyer", contact_id: c?.id, buyer_contact_id: c?.id, seller_contact_id: null, property_address: "1 Harbor Way" }],
        brokerage_settings: [{ id: id(), brokerage_id: B1, review_request_delay_days: 3, settings: { reputation_profiles: { google: { url: "https://g.page/r/CabcdEfgh123/review" } } } }],
        review_requests: [], notifications: [], messages: [],
      })
      const before = askSms.length
      const res = await drive(() => reviewAsk.askForReviewAtClose(mem, { brokerageId: B1, transactionId: TXR, source: "cron" }, {
        now: () => new Date(NOW),
        draft: async (svc: any, input: any) => { const rid = id(); svc.tables.review_requests.push({ id: rid, brokerage_id: input.brokerageId, contact_id: input.contactId, status: "pending", sent_at: null, platform: input.platform, created_at: new Date(NOW).toISOString() }); return { success: true, reviewRequestId: rid, message: "Hi, if you have a moment, an honest review would mean a lot: https://g.page/r/CabcdEfgh123/review", data: { subject: "How was your experience?" }, platform: input.platform, reviewUrl: "https://g.page/r/CabcdEfgh123/review" } },
        dispatchEmail: async () => ({ success: false, error: "SIMULATED — no e-mail is expected here" }),
        dispatchSms: async (p: Row) => { askSms.push(p); return { success: true, messageId: `rs-${askSms.length}` } },
        emit: async () => ({}), notifyBrokerageAdmins: async () => ({}), notifyAgent: async () => ({}),
        arbitrate: async () => ({ choice: "ask_now", decision: { waitHours: null, rationale: "the planner's verdict", source: "planner" } }),
      }))
      return { sent: askSms.length - before, results: (res.r as any)?.results ?? null, threw: res.threw }
    }
    const aTex = await askAtClose(tex), aFay = await askAtClose(fay), aOla = await askAtClose(ola), aIvy = await askAtClose(ivy)
    check("ITEM3 review-ask.ts:265 (driven) the cron's review ask texts a person WITH a text record; the flag alone: skipped no_channel, nothing sent",
      aTex.sent === 1 && aFay.sent === 0 && aFay.results?.[0]?.reason === "no_channel", { tex: aTex, fay: aFay, err: reviewAsk.__err })
    check("ITEM3 review-ask NEGATIVE another tenant's record is not read (Ola: no_channel); POSITIVE CONTROL the same record in this tenant (Ivy: texted)",
      aOla.sent === 0 && aOla.results?.[0]?.reason === "no_channel" && aIvy.sent === 1, { ola: aOla, ivy: aIvy })
  }

  section("G159-14 / canary 56  the legacy tcpa_consent flag authorizes NOTHING by itself — the ONE TCPA gate, driven")
  {
    const C_FLAG = id(), C_ROW = id(), C_PRIV = id(), C_OTHER = id()
    const mem = memSupabase({
      brokerages: [{ id: B1, name: BRAND }],
      contacts: [contactRow(C_FLAG, B1), contactRow(C_ROW, B1), contactRow(C_PRIV, B1), contactRow(C_OTHER, B1)],
      contact_consent_events: [], outbound_message_compliance_log: [], leads: [], platform_contract_templates: [],
      privacy_acceptances: [{ id: id(), contact_id: C_PRIV, user_id: null, brokerage_id: B1, evidence_kind: "consented", policy_type: "tcpa_consent", policy_version: "privacy-notice-fixture-v1", notice_template_id: null, accepted_at: new Date(NOW - 3 * DAY).toISOString() }],
    }, { uuidIds: true, stampCreatedAt: true })
    G.__E1.mem = mem
    const w = cc.consentComponentWording({ door: "listing_inquiry", brandName: BRAND })
    const coveredKey = typeof g14Rcc.CONSENT_PHONE_COVERED_KEY === "string" ? g14Rcc.CONSENT_PHONE_COVERED_KEY : "phone_covered"
    const recordBoxes = async (cid: string, covers: string) => {
      for (const [ch, txt] of [["sms", w.marketing.sms], ["voice", w.marketing.voice]] as const) {
        await quiet(() => g14Rcc.persistContactConsent({ brokerageId: B1, contactId: cid, consentText: `${w.marketingLead} ${txt} ${w.footer}`, consentSource: "listing_inquiry", consented: true, channel: "phone", stampPartyColumns: false, client: mem,
          scope: { textVersion: `${w.version}:listing_inquiry`, purposes: MARKETING_PURPOSES, channels: [ch], evidence: { [coveredKey]: covers, consent_box: `marketing_${ch}` }, idempotencyKey: `g14:${cid}:${ch}` } }))
      }
    }
    await recordBoxes(C_ROW, "3055550123")
    await recordBoxes(C_OTHER, "3055550777")
    const logs = () => mem.tables.outbound_message_compliance_log ?? []
    const send = async (cid: string, extra: Record<string, unknown> = {}, phone = PHONE) => {
      const res = await drive(() => g14Gate.enforceTCPACompliance({ channel: "sms", phone, contactId: cid, brokerageId: B1, ...extra }))
      return { r: res.r as any, threw: res.threw, log: logs().at(-1) ?? null }
    }
    const noEvidence = (x: { r: any; log: any }) => x.r?.allowed === false && x.r?.blockReason === "no_consent" && x.log?.details?.reason === "no_evidence"
    const flagText = await send(C_FLAG)
    const flagCampaign = await send(C_FLAG, { channelPurpose: "campaign" })
    const flagAi = await send(C_FLAG, { channel: "call", channelPurpose: "campaign", artificialVoice: true })
    check("C56 NEGATIVE (unproven legacy flag) tcpa_consent=true with NO consent record and NO privacy acceptance: a text, a campaign text and an AI-voice campaign call are ALL refused and logged 'no_evidence'",
      noEvidence(flagText) && noEvidence(flagCampaign) && noEvidence(flagAi), { flagText: flagText.r, flagCampaign: flagCampaign.r, flagAi: flagAi.r, log: flagAi.log?.details })
    const rowCampaign = await send(C_ROW, { channelPurpose: "campaign" })
    const rowAi = await send(C_ROW, { channel: "call", channelPurpose: "campaign", artificialVoice: true })
    const restsOn = (x: { r: any; log: any }, kind: string) => x.r?.blockReason === "quiet_hours" || x.log?.details?.consent_decision?.evidence === kind
    check("C56 POSITIVE CONTROL the same flag WITH the recorded text and call boxes for this number → the campaign text and the AI call pass consent, and the allowed log names the record they rest on",
      notConsentBlocked(rowCampaign.r) && notConsentBlocked(rowAi.r) && restsOn(rowCampaign, "consent_record") && restsOn(rowAi, "consent_record"), { rowCampaign: rowCampaign.r, rowAi: rowAi.r, log: rowCampaign.log?.details })
    const priv = await send(C_PRIV, { channelPurpose: "campaign" })
    check("C56 POSITIVE CONTROL a standing privacy acceptance for texts and calls is evidence too (the decision names it)", notConsentBlocked(priv.r) && restsOn(priv, "privacy_acceptance"), { r: priv.r, log: priv.log?.details })
    const txn = await send(C_FLAG, { transactional: true })
    check("C56 POSITIVE CONTROL a transactional text the person asked for keeps its own contract (not refused for consent)", notConsentBlocked(txn.r), txn.r)
    const otherHere = await send(C_OTHER, { channelPurpose: "campaign" })
    const otherThere = await send(C_OTHER, { channelPurpose: "campaign" }, "+13055550777")
    check("C56 NEGATIVE a consent recorded for ANOTHER number is not permission to text this one — the row names the number it covers", noEvidence(otherHere), { r: otherHere.r, log: otherHere.log?.details })
    check("C56 POSITIVE CONTROL the same record lets a text reach the number it names", notConsentBlocked(otherThere.r) && restsOn(otherThere, "consent_record"), otherThere.r)
    const emptyScope = { rows: [], optedOut: [], scopeReadable: true }
    const pd = g14Rcc.decidePromotionalContact?.({ channel: "sms", purpose: "market_updates", promotional: true, phone: PHONE, scope: emptyScope, privacy: { state: "none" } })
    const pn = g14Rcc.decidePromotionalContact?.({ channel: "sms", promotional: false, phone: PHONE, scope: emptyScope, privacy: { state: "none" } })
    check("C56 POSITIVE (pure) with nothing on record a promotional text is 'no_evidence', and a non-promotional one is answered with evidence null — which the gate refuses", pd?.allowed === false && pd?.basis === "no_evidence" && pn?.evidence === null, { pd, pn })
    const gateSrc = code("lib/communication/tcpa-gate.ts")
    const msg = code("lib/providers/messaging/index.ts")
    check("C56 POSITIVE every non-transactional text or call through the ONE gate meets the evidence rule, and both send primitives (sendSMS, placeCall) call that gate before any adapter",
      /if \(!input\.transactional\)[\s\S]*?if \(!decision\.evidence\)[\s\S]{0,200}"no_consent"/.test(gateSrc) && /export async function sendSMS[\s\S]*?enforceTCPACompliance\([\s\S]*?SMS_ADAPTERS\[/.test(msg) && /export async function placeCall[\s\S]*?enforceTCPACompliance\(/.test(msg))
  }

  section("G159-14 item 3  a cookie choice is not phone permission — 'Accept all' on the site banner, driven through the listing door")
  {
    const { mem, LA } = await listingDoor()
    G.__E1.cookie = choiceCookie(ackVersion, true, true, false)
    const accepted = await inquire(LA, "Cory", "+13055550133", {})
    const acceptedTicked = await inquire(LA, "Tess", "+13055550144", TEXT_TICK)
    G.__E1.cookie = null
    const cory = contactBy(mem, "Cory"), tess = contactBy(mem, "Tess")
    freshen(cory); freshen(tess)
    const coryGate = cory ? await campaignTextTo(cory) : null
    const tessGate = tess ? await campaignTextTo(tess) : null
    check("C55 NEGATIVE (driven, cookie agreement used as phone permission) a visitor who chose 'Accept all' cookies and ticked no marketing box gets NO marketing consent, and a campaign text to them is REFUSED",
      (accepted.r as any)?.success === true && !!cory && !consentRowsOf(mem, cory.id).some(isMarketingRow) && (coryGate?.r as any)?.allowed === false && (coryGate?.r as any)?.blockReason === "no_consent", { r: accepted.r, threw: accepted.threw, gate: coryGate?.r })
    check("C55 POSITIVE CONTROL with the same cookie, the visitor who ticked the separate text box may receive a campaign text — the box is the permission",
      (acceptedTicked.r as any)?.success === true && notConsentBlocked(tessGate?.r), { r: acceptedTicked.r, gate: tessGate?.r })
    const readsChoice = (s: string) => /siteTrackingChoices\(|siteChoicesFromCookieHeader\(|SITE_CHOICES_COOKIE|vip_privacy_choices/.test(s)
    const CONSENT_PATH = ["lib/contact-pipeline/contact-capture.ts", "lib/kernel/compliance/require-contact-consent.ts", "lib/communication/tcpa-gate.ts", "app/actions/listing-landing.ts", "lib/providers/dispatch.ts", "lib/providers/messaging/index.ts", "lib/kernel/compliance/check-suppression.ts"]
    check("C55 NEGATIVE the consent writers, the consent reader, the TCPA gate, the dispatcher and the send primitives never read the cookie choice",
      CONSENT_PATH.every((f) => code(f).length > 0 && !readsChoice(code(f))), CONSENT_PATH.filter((f) => !code(f) || readsChoice(code(f))))
    check("C55 POSITIVE CONTROL the cookie-read finder sees a planted read", readsChoice("const c = siteTrackingChoices({ cookieValue })") && !readsChoice("const c = consentGrantsFromComponent(body.consent)"))
    const qs = code("app/api/qr/submit/route.ts")
    const declAt = qs.indexOf("const siteChoice =")
    const uses = [...qs.matchAll(/\bsiteChoice\b/g)].map((m) => m.index ?? 0)
    check("C55 POSITIVE the QR form reads the cookie choice ONLY to decide whether its own earlier scan may be linked — after the consent was captured from the ticked boxes",
      declAt > 0 && uses.every((i) => i >= declAt && i < declAt + 600) && qs.indexOf("captureConsentedContact(") > 0 && qs.indexOf("captureConsentedContact(") < declAt && /consentGrantsFromComponent\(body\.consent/.test(qs))
  }

  section("G159-14  an opt-out is not bypassed by a different publisher — a STOP binds every sender and every record of that number in the brokerage (driven)")
  {
    const P1 = id(), P2 = id(), P3 = id()
    const mem = memSupabase({
      contacts: [{ ...contactRow(P1, B1), phone: "+13055550123", lead_source: "listing_inquiry" }, { ...contactRow(P2, B1), phone: "(305) 555-0123", lead_source: "partner_publisher" }, { ...contactRow(P3, B1), phone: "+13055550188" }],
      contact_suppression_list: [], platform_suppression_list: [], contact_consent_events: [], outbound_message_compliance_log: [],
    }, { uuidIds: true, stampCreatedAt: true })
    const stop = await drive(() => g14Sup.addSuppression({ brokerageId: B1, contactId: P1, phone: "+13055550123", channel: "sms", reason: "Replied STOP", source: "sms_stop" }, { client: mem }))
    const asOther = await drive(() => g14Sup.checkSuppression({ brokerageId: B1, contactId: P2, phone: "(305) 555-0123", channel: "sms" }, { client: mem }))
    const byNumber = await drive(() => g14Sup.checkSuppression({ brokerageId: B1, contactId: null, email: null, phone: "305-555-0123", channel: "sms" }, { client: mem }))
    const elsewhere = await drive(() => g14Sup.checkSuppression({ brokerageId: B1, contactId: P3, phone: "+13055550188", channel: "sms" }, { client: mem }))
    check("C55 POSITIVE (driven) a STOP texted in reply to one sender lands on the ONE suppression list", (stop.r as any)?.suppressed === true, stop)
    check("C55 NEGATIVE (driven, opt-out bypass by a different publisher) another record of the same number — another lead source, another spelling — is still SUPPRESSED, and so is a send that names only the number",
      (asOther.r as any)?.suppressed === true && (byNumber.r as any)?.suppressed === true, { asOther: asOther.r, byNumber: byNumber.r })
    check("C55 POSITIVE CONTROL a different number in the same brokerage is not suppressed (the list binds the number, not everyone)", (elsewhere.r as any)?.suppressed === false, elsewhere.r)
    check("C55 POSITIVE the text dispatcher asks the list by the NUMBER as well as by the contact",
      /checkSuppression\(\{\s*brokerageId: params\.brokerageId,\s*contactId: null,\s*email: null,\s*phone: params\.to,\s*channel: "sms"\s*\}\)/.test(code("lib/providers/dispatch.ts")))
  }

  section("G159-14  an unsubscribed person gets no promotional mix — a 'transactional' e-mail carrying a promotional block is marketing, and the unsubscribe binds it (driven)")
  {
    const cp = await tryLoad("lib/providers/campaign-purpose.ts")
    const U = id()
    const mem = memSupabase({
      contacts: [{ ...contactRow(U, B1), email: "una@example.test", email_unsubscribed: true, email_opt_out: true }],
      contact_suppression_list: [{ id: id(), brokerage_id: B1, contact_id: U, email: "una@example.test", phone: null, channel: "email", suppression_reason: "Unsubscribed from the footer link", source: "email_footer" }],
      platform_suppression_list: [],
    }, { uuidIds: true })
    const attr = String(cp.PROMOTIONAL_BLOCK_ATTR ?? "data-email-promotional")
    const classify = typeof cp.classifyEmailPrimaryPurpose === "function" ? cp.classifyEmailPrimaryPurpose : null
    const mixed = classify?.({ channelPurpose: "transactional", systemSource: "home_value_report", html: `<p>Your home value report is ready.</p><div ${attr}="1">New listings near you</div>` })
    const plain = classify?.({ channelPurpose: "transactional", systemSource: "home_value_report", html: `<p>Your home value report is ready.</p>` })
    const sMixed = await drive(() => g14Sup.checkSuppression({ brokerageId: B1, contactId: U, email: "una@example.test", channel: "email", transactionalBasis: mixed?.transactionalBasis ?? null }, { client: mem }))
    const sPlain = await drive(() => g14Sup.checkSuppression({ brokerageId: B1, contactId: U, email: "una@example.test", channel: "email", transactionalBasis: plain?.transactionalBasis ?? null }, { client: mem }))
    check("C55 NEGATIVE (driven, unsubscribed promotional mix) a report e-mail with a promotional block is judged MARKETING (no transactional basis), and the unsubscribe SUPPRESSES it",
      mixed?.commercial === true && mixed?.transactionalBasis === null && (sMixed.r as any)?.suppressed === true, { mixed, s: sMixed.r })
    check("C55 POSITIVE CONTROL the same report without the block is a verified transactional message, which a marketing unsubscribe does not stop",
      plain?.commercial === false && !!plain?.transactionalBasis && (sPlain.r as any)?.suppressed === false, { plain, s: sPlain.r })
  }

  section("G159-14 / canary 57  a QR scan is never promoted to a named person — the T47 / T55 checks above, by name")
  console.log("  · canary 57 is held by: 'T47 NEGATIVE a GENERIC code scanned from the same network and phone …', 'T47 NEGATIVE the SAME personal grant from a browser sending Global Privacy Control …', 'T47 NEGATIVE the same grant when the visitor's stored marketing choice is off …', 'T55 NEGATIVE the confidence function cannot be handed a network or browser signal …', with their positive controls")

  section("G159-14 item 4  who is responsible — the brokerage is the controller on its forms and VIPAgents.ai its processor; VIPAgents.ai is the controller on its own site")
  {
    const tenant = await renderHtml(g14Cb, "ConsentBoxes", { door: "web_form", brandName: BRAND, value: cc.EMPTY_CONSENT_VALUE, onChange: () => {} })
    const platform = await renderHtml(g14Cb, "ConsentBoxes", { door: "web_form", brandName: "VIPAgents.ai", value: cc.EMPTY_CONSENT_VALUE, onChange: () => {} })
    const demo = await renderHtml(await tryLoad("app/demo/demo-request-form.tsx"), "DemoRequestForm", {})
    const started = await renderHtml(await tryLoad("app/get-started/get-started-form.tsx"), "GetStartedForm", {})
    const t = tenant.html
    check("G14 POSITIVE (rendered) a brokerage's form names the brokerage as responsible for the information (the controller) and VIPAgents.ai as the processor acting on its instructions",
      /data-consent-wording="controller_statement_tenant"/.test(t) && t.includes(`${BRAND} is responsible for the information you give on this form (the controller)`) && t.includes(`VIPAgents.ai runs this website and its software for ${BRAND}`) && /\(the processor\)/.test(t), tenant.err ?? t.slice(-900))
    const platformAsController = (h: string) => /VIPAgents\.ai is responsible for the information/.test(h)
    check("G14 NEGATIVE (rendered) a brokerage's form never names VIPAgents.ai as the controller — and the same finder sees it on the platform's own form (positive control)", !platformAsController(t) && platformAsController(platform.html))
    check("G14 POSITIVE (rendered) the platform's own forms (demo request, get started) name VIPAgents.ai as the controller",
      [demo.html, started.html].every((h) => /data-consent-wording="controller_statement_platform"/.test(h) && platformAsController(h)), { demo: demo.err, started: started.err })
    const site = typeof cc.renderSiteWording === "function" ? cc.renderSiteWording("controller_statement_site", { brandName: cc.PLATFORM_CONTROLLER_NAME }) : null
    check("G14 POSITIVE the cookie banner (on every page) states both roles — on a brokerage's page the brokerage is the controller, on VIPAgents.ai's own pages VIPAgents.ai is",
      /renderSiteWording\("controller_statement_site"/.test(code("app/components/forms/ConsentBoxes.tsx")) && !!site && /that brokerage is responsible for your information \(the controller\)/.test(site.text) && /VIPAgents\.ai is responsible for it/.test(site.text), site?.text)
    const d04 = raw("docs/legal/drafts/v2026-12-04/04-PRIVACY-NOTICE.md")
    check("G14 POSITIVE the lines follow lane 159L's privacy-notice draft (§1.1 'Who is responsible': the brokerage responsible, the platform its service provider) and cite it — no forked long form",
      /### 1\.1 Who is responsible[\s\S]{0,300}is responsible for your information[\s\S]{0,300}service provider/.test(d04)
        && ["controller_statement_tenant", "controller_statement_platform", "controller_statement_site"].every((k) => (store.find((e) => e.key === k)?.evidence ?? []).some((x: string) => /159L/.test(x))))
  }

  section("G159-14 item 3  the banner's categories are the notice's categories (lane 159L draft 05 §3.1); keyboard and screen reader")
  {
    const d05 = raw("docs/legal/drafts/v2026-12-04/05-COOKIE-NOTICE-AND-PREFERENCES.md")
    const line = d05.split("\n").find((l) => l.startsWith("3.1 **Categories.**")) ?? ""
    const namesFrom = (l: string) => l.replace(/^[\s\S]*?offers:\s*/, "").replace(/\([^)]*\)/g, "").split(";").map((s) => s.replace(/\.\s*$/, "").trim()).filter(Boolean)
    const notice = namesFrom(line)
    const cats: any[] = Array.isArray(cc.SITE_NOTICE_CATEGORIES) ? cc.SITE_NOTICE_CATEGORIES : []
    const ours = cats.map((c) => String((typeof cc.renderSiteWording === "function" ? cc.renderSiteWording(c.wording, { brandName: BRAND })?.text : "") ?? "").split(":")[0].trim())
    const same = (a: string[], b: string[]) => a.length === b.length && a.every((x, i) => x.toLowerCase() === String(b[i] ?? "").toLowerCase())
    check(`G14 POSITIVE the banner shows exactly the notice's categories, in its order (${notice.join(" · ")})`, notice.length >= 4 && same(ours, notice), { notice, ours })
    check("G14 POSITIVE CONTROL the comparison fails on a planted three-category banner", !same(["Strictly necessary", "Analytics", "Marketing"], notice))
    // FIXTURE MOVED (wave 160 LP2): Functional got its switch, so the rule is stated as a rule — only Strictly necessary carries
    // none. The behaviour behind the switch is driven below, not read off a type.
    const necessary = cc.SITE_TRACKING_CATEGORY_WORDING?.necessary
    check("G14 POSITIVE every category but Strictly necessary has a switch the ONE decision honours",
      cats.length === 4 && cats.every((c) => c.wording === necessary ? c.switchId === null : !!c.switchId && typeof d0?.[c.switchId] === "boolean"), cats.map((c) => c.switchId))
    // DRIVEN behaviour (r8 E): Functional off → the partner-link (Functional) cookie is not set by its server door, and the
    // strictly necessary cookie (the saved choice itself) is still written by the banner's own writer.
    const boxesMod = await tryLoad("app/components/forms/ConsentBoxes.tsx")
    const jar: string[] = []
    const g = globalThis as any, hadDocument = g.document
    g.document = { set cookie(v: string) { jar.push(v) }, get cookie() { return jar.map((c) => c.split(";")[0]).join("; ") } }
    try { boxesMod.writeSiteChoices?.(false, false, false, false) } finally { g.document = hadDocument }
    const saved = jar[0]?.split(";")[0] ?? ""
    const ref = await tryLoad("app/api/ref/route.ts")
    const { NextRequest } = await import("next/server")
    const partner = async (cookie: string) => !!(await quiet(() => ref.GET?.(new NextRequest("https://app.vipagents.test/api/ref?code=PARTNER1", { headers: { cookie, "x-vercel-ip-country": "US" } }))) as any)?.cookies?.get?.("vip_aff_ref")
    check("G14 POSITIVE (driven) Functional off: the strictly necessary choice cookie is still written and no Functional cookie is set",
      /^vip_privacy_choices=v1%7C/.test(saved) && /%7Cf0$/.test(saved) && !(await partner(saved)), { saved, err: boxesMod.__err ?? ref.__err })
    check("G14 POSITIVE CONTROL (driven) the same door sets the partner cookie when Functional is on", await partner(saved.replace(/f0$/, "f1")), saved)
    const linking = typeof cc.renderSiteWording === "function" ? cc.renderSiteWording("cookie_category_marketing", { brandName: BRAND }) : null
    check("G14 POSITIVE the visit-linking category says in its own words that it is never permission to call or text", /never permission to call or text you/.test(String(linking?.text)), linking?.text)
    // Found by LOOKING at the rendered banner (G159-14 item 5): the retention line read "How long This website keeps it".
    const boxesCode = code("app/components/forms/ConsentBoxes.tsx")
    const siteBrand = boxesCode.match(/const SITE_BRAND = "([^"]+)"/)?.[1] ?? ""
    const retArg = boxesCode.match(/renderSiteWording\("tracking_retention_notice", \{ brandName: ([^}]+?) \}\)/)?.[1]?.trim() ?? ""
    const retBrand = retArg === "SITE_BRAND.toLowerCase()" ? siteBrand.toLowerCase() : retArg === "SITE_BRAND" ? siteBrand : ""
    const midSentenceCapital = (s: string) => /[a-z,;] This website\b/.test(s)
    const retShown = typeof cc.renderSiteWording === "function" && retBrand ? String(cc.renderSiteWording("tracking_retention_notice", { brandName: retBrand })?.text ?? "") : ""
    check("G14 POSITIVE the banner's retention line reads 'How long this website keeps it' — the site's name mid-sentence is in lower case",
      !!siteBrand && retShown.startsWith("How long this website keeps it") && !midSentenceCapital(retShown), { retArg, retShown })
    const retUpper = typeof cc.renderSiteWording === "function" && siteBrand ? String(cc.renderSiteWording("tracking_retention_notice", { brandName: siteBrand })?.text ?? "") : ""
    check("G14 POSITIVE CONTROL the mid-sentence capital finder flags the same line rendered with 'This website'", midSentenceCapital(retUpper), retUpper)
    const r0 = await renderHtml(g14Cb, "ConsentBoxes", { door: "web_form", brandName: BRAND, value: cc.EMPTY_CONSENT_VALUE, onChange: () => {} })
    const boxesIn = [...r0.html.matchAll(/<input[^>]*type="checkbox"[^>]*>/g)].map((m) => m[0])
    const idsIn = boxesIn.map((b) => b.match(/\bid="([^"]+)"/)?.[1] ?? "")
    check("G14 POSITIVE (rendered) keyboard and screen reader: every box is a native checkbox whose id a <label for> names, the optional boxes sit in a fieldset with a legend, nothing is taken out of the tab order",
      // c15:2026-12-07: the service line is a notice, so the boxes are exactly the offered optional ones — derived, never pinned.
      boxesIn.length === (cc.DEFAULT_OFFERED_CHANNELS?.length ?? -1) && idsIn.every((x) => !!x && labelled(r0.html, x)) && /<fieldset[\s\S]*?<legend/.test(r0.html) && !/tabindex="-1"/i.test(r0.html), { ids: idsIn, err: r0.err })
    const hasPhone = (s: string) => /type=\{?\s*["']tel["']|type:\s*["']tel["']|\?\s*["']tel["']|formHasPhoneField\(|autoComplete=\{?["']tel["']/.test(s)
    const W3 = ["app/widget/chat/widget-chat-client.tsx", "app/widget/[brokerageSlug]/widget-chat-client.tsx", "app/embed/[publicId]/embed-widget.tsx"]
    check("G14 POSITIVE all three chat widgets carry the automated-assistant notice, a phone field and the ONE consent component (its separate unchecked boxes, phone note and controller line)",
      W3.every((f) => { const s = code(f); return /<AutomatedAssistantNotice\b/.test(s) && hasPhone(s) && /<ConsentBoxes\b/.test(s) && /useConsentBoxes\(/.test(s) }), W3.filter((f) => { const s = code(f); return !(/<AutomatedAssistantNotice\b/.test(s) && hasPhone(s) && /<ConsentBoxes\b/.test(s)) }))
  }

  // ═══ FOLLOW-UP 4 · THE AGENT-INITIATED WHISPER BRIDGE (P0) + REVIEW R-04 · AND R-07 (THE WARM-TRANSFER TOKEN) ═════════════════
  section("FOLLOW-UP 4 (bridge-call P0, review R-04)  the whisper bridge judges the CONSUMER before any leg, rings only a VERIFIED line of the session user's own, and its TwiML leg is not a second way in — driven, Twilio SIMULATED and counted")
  {
    // ONE frozen instant for the whole block (never a calendar fixture against the real clock): 08:30 in Florida — the agent's
    // zone, open — and 05:30 in California, inside quiet hours. Every stamp below is relative to it.
    // Wave 159 lane TW (owner, Dec 22: "area code does NOT establish location"): a consumer is judged where their record PROVES
    // they are, so every consumer below carries a VERIFIED address (Florida; the California consumer's is California). With no
    // verified location the window must hold in every continental zone — 07:30 in Chicago at this instant, so refused (C_UNV).
    const RealDate = Date
    const FROZEN = RealDate.parse("2026-01-15T13:30:00.000Z")
    class FrozenDate extends RealDate {
      constructor(...args: unknown[]) {
        if (args.length === 0) super(FROZEN)
        else super(...(args as [number]))
      }
      static now(): number { return FROZEN }
    }
    const envBefore = { sid: process.env.TWILIO_ACCOUNT_SID, tok: process.env.TWILIO_AUTH_TOKEN, num: process.env.TWILIO_PHONE_NUMBER, relay: process.env.RELAY_SHARED_SECRET, cron: process.env.CRON_SECRET }
    const restoreEnv = (k: string, v: string | undefined) => { if (v === undefined) delete process.env[k]; else process.env[k] = v }
    ;(globalThis as any).Date = FrozenDate
    // The PLATFORM account the base door dialled on — dummy values, never real; every provider call below is a counted stub.
    process.env.TWILIO_ACCOUNT_SID = "AC-platform-simulated"
    process.env.TWILIO_AUTH_TOKEN = "platform-token-simulated"
    process.env.TWILIO_PHONE_NUMBER = "+15005550006"
    // The OLD shared secrets, set to sentinels so a leak into a URL is visible (R-07).
    process.env.RELAY_SHARED_SECRET = "relay-shared-SENTINEL"
    process.env.CRON_SECRET = "cron-SENTINEL"
    try {
      const iso = (ms: number) => new RealDate(ms).toISOString()
      const AG_U = id(), AG2_U = id(), TC_U = id(), CO_U = id(), OTHER_B_U = id(), AG1 = id(), AG2 = id(), TEAM = id(), NUM_ROW = id(), VC_WARM = id()
      const C_CLEAN = id(), C_DNC = id(), C_SUP = id(), C_OPT = id(), C_CA = id(), C_OTH = id(), C_TC = id(), C_B2 = id(), L_LEAD = id(), C_UNV = id()
      const AGENT_SELF_PHONE = "+13055550199" // what the agent wrote on their OWN users / agents row (R-04: self-writable)
      const VERIFIED = "+13055550188"        // a STAND-IN for a line the platform verified — no such store exists (the owner item)
      const TENANT_LINE = "+13055550100", B1_LINE = "+13055550900", TEAM_LINE = "+13055550902", CLEAN_PHONE = "+13055550123"
      const person = (cid: string, agentId: string | null, phone: string, extra: Row = {}): Row => ({
        id: cid, contact_id: id(), brokerage_id: B1, agent_id: agentId, first_name: "Pat", last_name: "Buyer", phone,
        // tcpa_consent FALSE on purpose: a person's own call needs no autodialer consent — and still never passes a do-not-call.
        tcpa_consent: false, dnc_status: false, dnc_verified_at: iso(FROZEN - DAY), sms_opt_out: false, phone_status: "valid",
        phone_validated_at: iso(FROZEN - DAY), email_opt_out: false, opt_out_channels: [], deleted_at: null,
        mailing_state: "FL", mailing_address_verified: true,
        // FIXTURE MOVED (wave 160 LP1): a Florida address needs its ZIP — the county picks the zone (no ZIP = both zones).
        mailing_zip: "33101", ...extra,
      })
      const mem = memSupabase({
        brokerages: [{ id: B1, name: BRAND, phone: B1_LINE }, { id: B2, name: "Other Realty", phone: "+13055550901" }],
        users: [
          { id: AG_U, brokerage_id: B1, user_type: "agent", phone: AGENT_SELF_PHONE, first_name: "Avery", last_name: "Agent", deleted_at: null },
          { id: AG2_U, brokerage_id: B1, user_type: "agent", phone: "+13055550198", deleted_at: null },
          { id: TC_U, brokerage_id: B1, user_type: "transaction_coordinator", phone: "+13055550197", deleted_at: null },
          { id: CO_U, brokerage_id: B1, user_type: "compliance_officer", phone: "+13055550196", deleted_at: null },
          { id: OTHER_B_U, brokerage_id: B2, user_type: "agent", phone: "+13055550195", deleted_at: null },
        ],
        agents: [
          { id: AG1, user_id: AG_U, brokerage_id: B1, team_id: null, location_id: null, is_active: true, phone_mobile: AGENT_SELF_PHONE, phone_office: null },
          { id: AG2, user_id: AG2_U, brokerage_id: B1, team_id: null, location_id: null, is_active: true, phone_mobile: "+13055550198", phone_office: null },
        ],
        teams: [{ id: TEAM, brokerage_id: B1, location_id: null, phone: TEAM_LINE, deleted_at: null }],
        locations: [], transaction_coordinators: [], transactions: [], transaction_assignments: [], listings: [], ai_identity_profiles: [],
        contacts: [
          person(C_CLEAN, AG1, CLEAN_PHONE),
          person(C_DNC, AG1, "+13055550124", { dnc_status: true }),
          person(C_SUP, AG1, "+13055550125"),
          person(C_OPT, AG1, "+13055550126"),
          person(C_CA, AG1, "+13105550127", { mailing_state: "CA" }),
          person(C_UNV, AG1, "+13055550132", { mailing_address_verified: false }), // a Florida address NOBODY verified — proves nothing
          person(C_OTH, AG2, "+13055550128"),
          person(C_TC, AG2, "+13055550129", { tc_user_id: TC_U }),
          { ...person(C_B2, null, "+13055550130"), brokerage_id: B2 },
        ],
        leads: [{ id: L_LEAD, brokerage_id: B1, agent_id: AG1, contact_id: null, phone: "+13055550131", phone_digits: "3055550131", status: "new" }],
        contact_suppression_list: [{ id: id(), brokerage_id: B1, contact_id: C_SUP, email: null, phone: "+13055550125", channel: "phone", suppression_reason: "Asked not to be called again", source: "manual" }],
        platform_suppression_list: [],
        contact_consent_events: [{ id: id(), brokerage_id: B1, contact_id: C_OPT, lead_id: null, consent_type: "tcpa", consent_text: "Replied: do not call me again", consent_source: "manual", consented: false, purposes: [], channels: [], created_at: iso(FROZEN - 2 * DAY) }],
        privacy_acceptances: [], platform_contract_templates: [], outbound_message_compliance_log: [],
        tenant_phone_numbers: [{ id: NUM_ROW, brokerage_id: B1, phone_number: TENANT_LINE, agent_user_id: null, is_active: true }],
        platform_credentials: [{ id: id(), brokerage_id: B1, platform: "twilio_subaccount", account_id: "AC-sub-b1-simulated", access_token: "sub-token-b1-simulated", is_active: true }],
        voice_calls: [{ id: VC_WARM, brokerage_id: B1, vendor_call_id: "CA-caller-1", phone_to: TENANT_LINE, phone_from: "+13055550170", call_type: "ai_inbound", direction: "inbound", status: "in_progress", outcome: null }],
        call_whisper_logs: [], activities: [], agent_action_ledger: [], notifications: [],
      }, { uuidIds: true, stampCreatedAt: true })
      G.__E1.mem = mem
      G.__E1.calls = []
      G.__E1.connector = []
      const legs = () => ((G.__E1.calls ?? []) as any[]).length + ((G.__E1.connector ?? []) as any[]).filter((c) => /\/Calls\.json$/.test(String(c.path ?? ""))).length
      const rungNumbers = () => [...((G.__E1.calls ?? []) as any[]).map((c) => c.to), ...((G.__E1.connector ?? []) as any[]).map((c) => c.to)]
      const sessionAs = (userId: string, userType: string, agentId: string | null, extra: Row = {}) => {
        G.__E1.session = { userId, agentId, brokerageId: B1, teamId: null, userType, isAuthenticated: true, isImpersonating: false, impersonatorUserId: null, impersonationMode: null, ...extra }
      }
      const door = await tryLoad("app/actions/voice-call-bridge.ts")
      const outbound = await tryLoad("lib/voice/twilio-outbound.ts")
      const wbs = await tryLoad("lib/voice/whisper-bridge-status.ts")
      const cmp = await tryLoad("lib/communication/call-compliance.ts")
      const tv = await tryLoad("lib/voice/twilio-voice.ts")
      const bridgeRoute = await tryLoad("app/api/twiml/whisper-bridge/route.ts")
      const { NextRequest } = await import("next/server")
      const CONTEXT = "viewed 12 Palm St three times this week"
      const viaDoor = async (contactId: string, body: Row = {}) => {
        const before = legs()
        const res = await drive(() => door.initiateWhisperBridge({ contactId, context: CONTEXT, ...body }))
        return { r: res.r as any, threw: res.threw, placed: legs() - before }
      }
      const viewerOf = (userId: string, userType: string, agentId: string | null) => ({ userId, brokerageId: B1, userType, agentId })
      const verifiedStandIn = async () => ({ ok: true as const, number: VERIFIED })
      const viaChokepoint = async (viewer: Row, targetId: string) => {
        const before = legs()
        const res = await drive(() => outbound.placeWhisperBridgeCall(mem, { viewer, targetId, context: CONTEXT }, { verifiedAgentLine: verifiedStandIn }))
        return { r: res.r as any, threw: res.threw, placed: legs() - before }
      }
      const ledgerFor = (subjectId: string) => ((mem.tables.agent_action_ledger ?? []) as Row[]).filter((r) => r.subject_id === subjectId && r.action === "comms.voice.call")
      const tcpaLogFor = (contactId: string) => ((mem.tables.outbound_message_compliance_log ?? []) as Row[]).filter((r) => r.contact_id === contactId && r.channel === "call")
      const postTwiml = async (route: any, url: string, params: Record<string, string>, sig: string | null) => {
        const res = await drive(() => route.POST(new NextRequest(url, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded", ...(sig ? { "x-twilio-signature": sig } : {}) }, body: new URLSearchParams(params).toString() })))
        const r = res.r as any
        return { status: (r?.status ?? null) as number | null, body: r && typeof r.text === "function" ? String(await r.text()) : "", threw: res.threw }
      }
      const twSign = (authToken: string, url: string, params: Record<string, string>): string => (typeof tv.computeTwilioSignature === "function" ? tv.computeTwilioSignature(authToken, url, params) : "")
      const AGENT = viewerOf(AG_U, "agent", AG1)

      // ── R-04 · the production door never rings an unverified number ──
      sessionAs(AG_U, "agent", AG1)
      const prod = await viaDoor(C_CLEAN)
      const prodLedger = ledgerFor(C_CLEAN).at(-1)
      check("F4/R-04 NEGATIVE (the REAL door, production) no verified-for-calls line exists, so the bridge is REFUSED in words ('verify your phone for calling first'), 0 legs placed — the self-written users.phone is never rung and no whisper names the contact to it",
        prod.placed === 0 && prod.r?.success === false && /verify your phone for calling first/i.test(String(prod.r?.error)) && prod.r?.blockReason === "agent_line_unverified" && !rungNumbers().includes(AGENT_SELF_PHONE),
        { r: prod.r, threw: prod.threw, placed: prod.placed, rung: rungNumbers() })
      check("F4/R-04 POSITIVE the refusal is EVIDENCE: one action-ledger row — who asked (the session user), which contact, skipped, and why",
        !!prodLedger && prodLedger.actor_user_id === AG_U && prodLedger.status === "skipped" && prodLedger.outcome === "agent_line_unverified" && prodLedger.system_source === "agent_whisper_bridge", prodLedger)

      // ── the CLEAN contact (positive control for every consumer negative below) ──
      const clean = await viaChokepoint(AGENT, C_CLEAN)
      const leg = ((G.__E1.calls ?? []) as any[]).at(-1) ?? {}
      const vcRow = ((mem.tables.voice_calls ?? []) as Row[]).find((r) => r.contact_id === C_CLEAN && r.call_type === "agent_call")
      const cleanLedger = ledgerFor(C_CLEAN).at(-1)
      const cleanLog = tcpaLogFor(C_CLEAN).at(-1)
      check("F4 POSITIVE CONTROL a clean contact (no consent flag at all — a person's own call needs none) → EXACTLY ONE leg: to the verified line, from the TENANT's number, on the TENANT's own Twilio account",
        clean.placed === 1 && clean.r?.ok === true && leg.to === VERIFIED && leg.from === TENANT_LINE && leg.account === "AC-sub-b1-simulated", { r: clean.r, threw: clean.threw, leg })
      check("F4 POSITIVE the leg's URL carries ONE signed token — never the consumer's number, never the whisper's words, never a shared secret",
        /\/api\/twiml\/whisper-bridge\?step=answer&token=[A-Za-z0-9_.%-]+$/.test(String(leg.url)) && !String(leg.url).includes("3055550123") && !/whisper=|contactPhone=|SENTINEL/.test(String(leg.url)) && /step=status&b=/.test(String(leg.statusCallback)), leg)
      check("F4 POSITIVE the call row was written BEFORE the dial and the allowed call left evidence: the ledger row (executed, dialed, the session user, the contact) and the TCPA log row (allowed, this contact, a live human call)",
        !!vcRow && vcRow.phone_from === TENANT_LINE && vcRow.phone_to === CLEAN_PHONE && vcRow.vendor_call_id === "CA-simulated" && vcRow.compliance_passed === true
          && !!cleanLedger && cleanLedger.status === "executed" && cleanLedger.outcome === "dialed" && cleanLedger.actor_user_id === AG_U
          && !!cleanLog && cleanLog.decision === "allowed" && cleanLog.details?.live_human_call === true, { vcRow, cleanLedger, cleanLog })

      // ── the consumer negatives: each 0 legs through the REAL door and 0 past a verified line, the refusal naming the reason ──
      const dncDoor = await viaDoor(C_DNC)
      const dnc = await viaChokepoint(AGENT, C_DNC)
      check("F4 NEGATIVE (do-not-call) dnc_status on the CONSUMER → 0 legs through the real door AND 0 even past a verified line; the refusal names do-not-call",
        dncDoor.placed === 0 && dnc.placed === 0 && dnc.r?.ok === false && /DNC/i.test(String(dnc.r?.error)), { door: dncDoor.r, r: dnc.r, threw: dnc.threw })
      const supDoor = await viaDoor(C_SUP)
      const sup = await viaChokepoint(AGENT, C_SUP)
      check("F4 NEGATIVE (suppression list) 'asked not to be called again' on contact_suppression_list → 0 legs (door and past a verified line); the refusal quotes the row",
        supDoor.placed === 0 && sup.placed === 0 && sup.r?.blockReason === "suppressed" && /Asked not to be called again/.test(String(sup.r?.error)), { door: supDoor.r, r: sup.r })
      const optDoor = await viaDoor(C_OPT)
      const opt = await viaChokepoint(AGENT, C_OPT)
      const optLog = tcpaLogFor(C_OPT).at(-1)
      check("F4 NEGATIVE (recorded opt-out) a withdrawal on the consent ledger → 0 legs; the TCPA log records the refusal for THIS contact as a live human call",
        optDoor.placed === 0 && opt.placed === 0 && opt.r?.blockReason === "opted_out" && /withdrawn/i.test(String(opt.r?.error)) && optLog?.decision === "blocked" && optLog?.details?.live_human_call === true, { door: optDoor.r, r: opt.r, optLog })
      // PIN MOVED (wave 159 lane TW): the zone comes from a VERIFIED location, never the area code. Old pin: checkQuietHours(VERIFIED)
      // alone was "inside calling hours" because 305 → Florida. New pin: the same verdict needs the verified Florida address.
      const qhAgent = typeof cmp.checkQuietHours === "function" ? cmp.checkQuietHours(VERIFIED, undefined, /* FIXTURE MOVED (wave 160 LP1): the county ZIP picks the zone */ { verifiedState: "FL", verifiedZip: "33101" }) : null
      const qhConsumer = typeof cmp.checkQuietHours === "function" ? cmp.checkQuietHours("+13105550127", undefined, { verifiedState: "CA" }) : null
      const qhAreaOnly = typeof cmp.checkQuietHours === "function" ? cmp.checkQuietHours(VERIFIED) : null
      const caDoor = await viaDoor(C_CA)
      const ca = await viaChokepoint(AGENT, C_CA)
      const unv = await viaChokepoint(AGENT, C_UNV)
      check("F4 POSITIVE CONTROL (the frozen clock) a VERIFIED Florida address is inside calling hours and a VERIFIED California address is not",
        qhAgent?.allowed === true && qhAgent?.basis === "verified_address" && qhConsumer?.allowed === false, { qhAgent, qhConsumer })
      check("F4 REGRESSION (old rule now fails) the 305 area code ALONE no longer opens the window: with no verified location it must hold in every continental zone — 07:30 in Chicago → refused; and the contact whose Florida address nobody verified is refused for quiet hours, 0 legs",
        qhAreaOnly?.allowed === false && qhAreaOnly?.basis === "conservative" && qhAreaOnly?.recipientState === null && unv.placed === 0 && unv.r?.blockReason === "quiet_hours", { qhAreaOnly, unv: unv.r })
      check("F4 NEGATIVE (quiet hours in the CONSUMER's zone) 05:30 where the consumer lives → 0 legs even though the agent's zone is open",
        caDoor.placed === 0 && ca.placed === 0 && ca.r?.blockReason === "quiet_hours", { door: caDoor.r, r: ca.r })
      const leadDoor = await viaDoor(L_LEAD)
      check("F4 NEGATIVE (lead stage — leads belong to the brokerage) a lead id through the real door → 0 legs, refused by the ONE lead-stage rule in words",
        leadDoor.placed === 0 && leadDoor.r?.success === false && /lead/i.test(String(leadDoor.r?.error)) && ["lead_stage", "lead_converted"].includes(String(leadDoor.r?.blockReason)), leadDoor.r)

      // ── reach and identity from the SESSION ──
      const oth = await viaDoor(C_OTH)
      const othPast = await viaChokepoint(AGENT, C_OTH)
      check("F4 NEGATIVE (another agent's contact) refused before any leg — through the door and past a verified line",
        oth.placed === 0 && oth.r?.blockReason === "not_your_contact" && othPast.placed === 0 && othPast.r?.blockReason === "not_your_contact", { door: oth.r, past: othPast.r })
      sessionAs(TC_U, "transaction_coordinator", null)
      const tcNo = await viaDoor(C_OTH)
      const tcYes = await viaDoor(C_TC)
      const tcPast = await viaChokepoint(viewerOf(TC_U, "transaction_coordinator", null), C_TC)
      check("F4 NEGATIVE (a coordinator, contact NOT assigned to them) → refused, 0 legs", tcNo.placed === 0 && tcNo.r?.blockReason === "not_your_contact", tcNo.r)
      check("F4 POSITIVE CONTROL the same coordinator on a contact ASSIGNED to them passes reach (the door then stops only at the unverified line) and, past a verified line, places exactly one leg",
        tcYes.placed === 0 && tcYes.r?.blockReason === "agent_line_unverified" && tcPast.placed === 1 && tcPast.r?.ok === true, { door: tcYes.r, past: tcPast.r })
      sessionAs(CO_U, "compliance_officer", null)
      const co = await viaDoor(C_CLEAN)
      check("F4 NEGATIVE a compliance officer reviews calls and does not place them → refused, 0 legs", co.placed === 0 && co.r?.blockReason === "seat_may_not_call", co.r)
      sessionAs(AG_U, "agent", AG1)
      const b2 = await viaDoor(C_B2)
      check("F4 NEGATIVE (another tenant's contact id) → 'not in your brokerage', 0 legs (already refused at base — kept as the regression proof)", b2.placed === 0 && b2.r?.blockReason === "target_not_in_tenant", b2.r)
      const bodyAgent = await viaDoor(C_CLEAN, { agentId: AG2, agentPhone: "+13055550111", to: "+13055550111" })
      const bodyLedger = ledgerFor(C_CLEAN).at(-1)
      check("F4 NEGATIVE (body-supplied agent id and number) ignored: judged as the SESSION user (the unverified-line refusal), 0 legs, nothing ever rang the body's number, and the ledger names the session user",
        bodyAgent.placed === 0 && bodyAgent.r?.blockReason === "agent_line_unverified" && !rungNumbers().includes("+13055550111") && bodyLedger?.actor_user_id === AG_U, { r: bodyAgent.r, bodyLedger })
      sessionAs(AG_U, "agent", AG1, { isImpersonating: true, impersonatorUserId: id(), impersonationMode: "read_only" })
      const imp = await viaDoor(C_CLEAN)
      check("F4 NEGATIVE an impersonation session (a support investigation) never rings a consumer as someone else → refused, 0 legs", imp.placed === 0 && imp.r?.blockReason === "impersonation", imp.r)
      G.__E1.session = null
      const anon = await viaDoor(C_CLEAN)
      check("F4 NEGATIVE nobody signed in → refused, 0 legs", anon.placed === 0 && anon.r?.success === false, anon.r)

      // ── the TwiML leg is not a second way in ──
      const answerUrl = String(leg.url ?? "")
      const answerParams = { CallSid: "CA-simulated", To: VERIFIED, From: TENANT_LINE, CallStatus: "in-progress" }
      const goodSig = twSign("sub-token-b1-simulated", answerUrl, answerParams)
      const ok1 = answerUrl ? await postTwiml(bridgeRoute, answerUrl, answerParams, goodSig) : { status: null, body: "", threw: "no leg url" }
      check("F4 POSITIVE CONTROL the answered agent leg (valid token + the TENANT's Twilio signature) gets the whisper, then a <Dial> to the consumer's number read from the contact row, under the tenant's caller ID",
        ok1.status === 200 && ok1.body.includes(`<Dial callerId="${TENANT_LINE}">${CLEAN_PHONE}</Dial>`) && ok1.body.includes("This is Pat Buyer"), ok1)
      const crafted = `${ORIGIN}/api/twiml/whisper-bridge?contactPhone=${encodeURIComponent("+13055550999")}&whisper=${encodeURIComponent("hello")}`
      const craftedRes = await postTwiml(bridgeRoute, crafted, { CallSid: "CA-x" }, twSign("platform-token-simulated", crafted, { CallSid: "CA-x" }))
      check("F4 NEGATIVE (a crafted TwiML URL) the old `?contactPhone=…&whisper=…` shape, validly signed with the platform token, is REFUSED (401) and dials nothing",
        craftedRes.status === 401 && !craftedRes.body.includes("<Dial"), craftedRes)
      const noTok = `${ORIGIN}/api/twiml/whisper-bridge?step=answer`
      const noTokRes = await postTwiml(bridgeRoute, noTok, answerParams, twSign("sub-token-b1-simulated", noTok, answerParams))
      // Tamper INSIDE the token, on a character that carries all six bits. (Flipping the URL's LAST character was a flaky test:
      // the final base64url character of a signature holds padding bits, so B/C/D → A decoded to the same bytes about 1 run in 20.)
      const flipCh = (ch: string | undefined) => (ch === "A" ? "B" : "A")
      const tokAt = answerUrl.indexOf("token=") + "token=".length
      const tampered = tokAt > "token=".length ? `${answerUrl.slice(0, tokAt + 2)}${flipCh(answerUrl[tokAt + 2])}${answerUrl.slice(tokAt + 3)}` : answerUrl.replace(/.$/, (ch) => flipCh(ch))
      const tamperedRes = await postTwiml(bridgeRoute, tampered, answerParams, twSign("sub-token-b1-simulated", tampered, answerParams))
      const expiredTok = typeof wbs.signWhisperBridgeToken === "function" ? await wbs.signWhisperBridgeToken({ b: B1, vc: String(vcRow?.id ?? ""), c: C_CLEAN, u: AG_U, a: "3055550188" }, FROZEN - 6 * 60_000) : null
      const expiredUrl = `${ORIGIN}/api/twiml/whisper-bridge?step=answer&token=${encodeURIComponent(String(expiredTok ?? ""))}`
      const expiredRes = await postTwiml(bridgeRoute, expiredUrl, answerParams, twSign("sub-token-b1-simulated", expiredUrl, answerParams))
      const platformSigned = await postTwiml(bridgeRoute, answerUrl, answerParams, twSign("platform-token-simulated", answerUrl, answerParams))
      check("F4 NEGATIVE the answer step refuses (401, no <Dial>) with no token, a tampered token, an EXPIRED token, and a valid token signed by the wrong Twilio account (the platform's)",
        [noTokRes, tamperedRes, expiredRes, platformSigned].every((x) => x.status === 401 && !x.body.includes("<Dial")) && !!expiredTok,
        { noTok: noTokRes.status, tampered: tamperedRes.status, expired: expiredRes.status, platformSigned: platformSigned.status })
      const wrongLegParams = { ...answerParams, To: "+13055550111" }
      const wrongLeg = await postTwiml(bridgeRoute, answerUrl, wrongLegParams, twSign("sub-token-b1-simulated", answerUrl, wrongLegParams))
      check("F4 NEGATIVE a signed answer for a leg that rang a DIFFERENT number than the token names speaks a refusal and dials nobody", wrongLeg.status === 200 && !wrongLeg.body.includes("<Dial") && /not placed to this phone/i.test(wrongLeg.body), wrongLeg)
      // The bridge-time re-judge: a "don't call me" recorded while the agent's phone rang.
      ;(mem.tables.contact_suppression_list as Row[]).push({ id: id(), brokerage_id: B1, contact_id: C_CLEAN, email: null, phone: CLEAN_PHONE, channel: "phone", suppression_reason: "Said stop while the agent was being rung", source: "manual" })
      const rejudge = await postTwiml(bridgeRoute, answerUrl, answerParams, goodSig)
      const vcAfter = ((mem.tables.voice_calls ?? []) as Row[]).find((r) => r.id === vcRow?.id)
      check("F4 NEGATIVE (bridge-time re-judge) a suppression recorded between the two legs → the answer speaks the refusal to the agent, dials NOBODY, and the call row says blocked (positive control: the same request bridged a moment earlier)",
        rejudge.status === 200 && !rejudge.body.includes("<Dial") && /will not be connected/i.test(rejudge.body) && vcAfter?.status === "blocked", { rejudge, status: vcAfter?.status })
      const statusUrl = String(leg.statusCallback ?? "")
      const statusParams = { CallSid: "CA-simulated", CallStatus: "completed", CallDuration: "42" }
      const statusBad = await postTwiml(bridgeRoute, statusUrl, statusParams, twSign("platform-token-simulated", statusUrl, statusParams))
      const durBefore = vcAfter?.duration_seconds ?? null
      const statusOk = await postTwiml(bridgeRoute, statusUrl, statusParams, twSign("sub-token-b1-simulated", statusUrl, statusParams))
      const vcFinal = ((mem.tables.voice_calls ?? []) as Row[]).find((r) => r.id === vcRow?.id)
      check("F4 NEGATIVE/POSITIVE the status callback needs the TENANT's signature (the platform's → 401, row untouched); signed by the tenant it stamps the call row of THAT tenant",
        statusBad.status === 401 && durBefore == null && statusOk.status === 200 && vcFinal?.duration_seconds === 42, { bad: statusBad.status, ok: statusOk.status, dur: vcFinal?.duration_seconds })

      // ── where the bridge's connection comes from ──
      const noConn = memSupabase({ ...Object.fromEntries(Object.entries(mem.tables).map(([k, v]) => [k, (v as Row[]).map((r) => ({ ...r }))])) }, { uuidIds: true, stampCreatedAt: true, refuse: { platform_credentials: "permission denied for table platform_credentials" } })
      const noNum = memSupabase({ ...Object.fromEntries(Object.entries(mem.tables).map(([k, v]) => [k, (v as Row[]).map((r) => ({ ...r }))])), tenant_phone_numbers: [] }, { uuidIds: true, stampCreatedAt: true })
      // The re-judge row above is lifted in each variant, and each variant is ALSO what createServiceClient() returns while it is
      // driven (the suppression gate reads through the service client, not the one handed to the chokepoint).
      const fresh = (m: MemClient) => { const rows = m.tables.contact_suppression_list as Row[]; m.tables.contact_suppression_list = rows.filter((r) => r.contact_id !== C_CLEAN); return m }
      const asService = async (m: MemClient) => {
        G.__E1.mem = fresh(m)
        try { return await drive(() => outbound.placeWhisperBridgeCall(m, { viewer: AGENT, targetId: C_CLEAN, context: CONTEXT }, { verifiedAgentLine: verifiedStandIn })) } finally { G.__E1.mem = mem }
      }
      const before2 = legs()
      const connRes = await asService(noConn)
      const numRes = await asService(noNum)
      check("F4 NEGATIVE (tenant telephony) the tenant's connection unreadable, or no tenant number to call from → refused in words, 0 legs — never the platform's own number (TWILIO_PHONE_NUMBER is set here and never used)",
        legs() === before2 && (connRes.r as any)?.blockReason === "tenant_telephony_unconfigured" && (numRes.r as any)?.blockReason === "no_tenant_number" && !rungNumbers().includes("+15005550006") && !((G.__E1.calls ?? []) as any[]).some((c) => c.from === "+15005550006"),
        { conn: connRes.r, num: numRes.r })

      // ── the seam is the proof's alone; the sweep ──
      const PRODUCT_CALLERS = ["app/actions/voice-call-bridge.ts", "app/actions/copilot.ts", "app/leads/page.tsx", "app/dashboard/agent/page.tsx", "app/dashboard/voice/isa/contact-history-sheet.tsx"]
      const namesSeam = (s: string) => /\bverifiedAgentLine\b/.test(s)
      check("F4 POSITIVE no product caller can hand the chokepoint a 'verified' line — the seam is named only where it is defined (comment-stripped source)",
        PRODUCT_CALLERS.every((f) => code(f).length > 0 && !namesSeam(code(f))) && /placeWhisperBridgeCall\(createServiceClient\(\), \{[\s\S]{0,400}?\}\)/.test(code("app/actions/voice-call-bridge.ts")))
      check("F4 POSITIVE CONTROL the seam finder sees a planted product call that passes a verified line", namesSeam(stripComments("await placeWhisperBridgeCall(svc, input, { verifiedAgentLine: async () => ({ ok: true, number: x }) })")))
      const walkCode = (dir: string, out: string[] = []): string[] => {
        for (const e of readdirSync(join(ROOT, dir), { withFileTypes: true })) {
          if (e.name === "node_modules" || e.name.startsWith(".")) continue
          const rel = `${dir}/${e.name}`
          if (e.isDirectory()) walkCode(rel, out)
          else if (/\.(ts|tsx)$/.test(e.name)) out.push(rel)
        }
        return out
      }
      const DIAL_SITE = /\bplaceCall\s*\(|<Dial[\s>$]|\btwimlTransfer\s*\(|\bredirectLiveCallToDial\s*\(|\btwimlJoinConference\s*\(/
      const sites = [...walkCode("app"), ...walkCode("lib")].filter((f) => DIAL_SITE.test(code(f))).sort()
      const VERDICTS: Record<string, string> = {
        "lib/providers/twilio/client.ts": "the adapter itself (definition)",
        "lib/providers/messaging/index.ts": "definition; calls the ONE TCPA gate first — no product caller since this fix",
        "lib/voice/twilio-outbound.ts": "FIXED — the AI dial (consumer is the dialled party, full stack) and the whisper bridge (consumer judged before the leg and again at answer; agent leg = a verified line only)",
        "lib/voice/whisper-bridge-status.ts": "FIXED — the bridge <Dial>: signed token + tenant signature + re-judge; number read from the contact row",
        "lib/voice/warm-transfer.ts": "SAFE — consumer-STARTED call; rings only an office-controlled roster line; per-call token (R-07)",
        "lib/voice/reception-brain.ts": "SAFE — TwiML builder; its forward number is roster-gated (tenant) or the platform's own env line",
        "app/api/voice/twilio/whisper/route.ts": "SAFE — joins the agent leg into the conference the consumer started; per-call token",
        "app/api/voice/twilio/turn/route.ts": "SAFE — consumer-started inbound; forward number roster-gated (resolveInboundContext) or platform env",
        "app/api/voice/relay/plan/route.ts": "SAFE — consumer-started inbound; forward number roster-gated (resolveInboundContext) or platform env",
        "lib/kernel/manager-registry.ts": "NOT A SITE — the words 'transfer → <Dial> the human' inside the inbound-voice manager's description string",
      }
      const unjudged = sites.filter((f) => !VERDICTS[f])
      console.log(`  · sweep: ${sites.length} files carry a dial / bridge / transfer site — ${sites.map((f) => `${f} [${VERDICTS[f] ?? "UNJUDGED"}]`).join("; ")}`)
      check(`F4 POSITIVE the sweep: every file with a placeCall( / <Dial / transfer / conference-join site in app/ and lib/ (${sites.length}) carries a verdict, and none is unjudged`, sites.length >= 6 && unjudged.length === 0, unjudged)
      check("F4 POSITIVE CONTROL the sweep's finder sees a planted agent dial and ignores the same text in a comment",
        DIAL_SITE.test(stripComments("await placeCall({ to: agent.phone, twimlUrl })")) && !DIAL_SITE.test(stripComments("// await placeCall({ to: agent.phone })")))
      const tcpaSrc = code("lib/communication/tcpa-gate.ts")
      check("F4 POSITIVE the one TCPA gate lifts ONLY written consent for a live human call — the revocation decision, do-not-call and quiet hours still run — quiet hours judged on the person's PROVEN location, never the number alone (comment-stripped source)",
        /!input\.transactional && !live && contact\.tcpa_consent !== true/.test(tcpaSrc) && /readPromotionalContactDecision\(svc/.test(tcpaSrc) && /checkQuietHours\(input\.phone\b/.test(tcpaSrc) && /recipientLocationEvidence\(/.test(tcpaSrc) && !/checkQuietHours\(input\.phone\)/.test(tcpaSrc) && !/contact_suppression_list/.test(raw("lib/communication/tcpa-gate.ts")))

      // ═══ R-07 · THE WARM-TRANSFER TOKEN ═══
      section("R-07  the warm-transfer whisper URL carries a PER-CALL signed token (tenant · call · purpose · number · minutes) — never RELAY_SHARED_SECRET, never CRON_SECRET; and it rings only an office-controlled line")
      const wt = await tryLoad("lib/voice/warm-transfer.ts")
      const sc = await tryLoad("lib/security/secret-crypto.ts")
      const warmRoute = await tryLoad("app/api/voice/twilio/whisper/route.ts")
      const ctxFor = (forwardNumber: string) => ({ brokerageId: B1, agentUserId: null, numberRowId: NUM_ROW, forwardNumber, authToken: "sub-token-b1-simulated", identity: {} })
      const warmInput = { callerCallSid: "CA-caller-1", callerLabel: "Ann Caller", topic: "the Palm St listing", voiceCallId: VC_WARM }
      const bridge = async (forwardNumber: string) => {
        const before = legs()
        const res = await drive(() => wt.startWarmBridge(mem, ctxFor(forwardNumber), warmInput))
        return { r: res.r, threw: res.threw, placed: legs() - before, leg: ((G.__E1.calls ?? []) as any[]).at(-1) }
      }
      const warmOk = await bridge(B1_LINE)
      const warmUrl = String(warmOk.leg?.url ?? "")
      check("R-07 POSITIVE the brokerage's own line → the bridge rings it once, from the tenant's number, and the URL carries a signed token and nothing else — no shared secret, no caller words",
        warmOk.r === true && warmOk.placed === 1 && warmOk.leg?.to === B1_LINE && warmOk.leg?.from === TENANT_LINE && /\/api\/voice\/twilio\/whisper\?step=whisper&token=[A-Za-z0-9_.%-]+$/.test(warmUrl)
          && !/SENTINEL|label=|topic=|conf=|caller=/.test(`${warmUrl} ${warmOk.leg?.statusCallback ?? ""}`), { r: warmOk.r, threw: warmOk.threw, leg: warmOk.leg })
      const warmTeam = await bridge(TEAM_LINE)
      check("R-07 POSITIVE CONTROL a team's line (an office-controlled line) is on the roster too", warmTeam.r === true && warmTeam.placed === 1 && warmTeam.leg?.to === TEAM_LINE, warmTeam.r)
      const warmSelf = await bridge(AGENT_SELF_PHONE)
      const warmContact = await bridge(CLEAN_PHONE)
      check("R-07/R-04 NEGATIVE an agent's self-written line (users.phone / agents.phone_mobile — written by the person on their own row) and a CONTACT's number are both refused: 0 legs",
        warmSelf.r === false && warmSelf.placed === 0 && warmContact.r === false && warmContact.placed === 0, { self: warmSelf.r, contact: warmContact.r })
      const keyBefore = process.env.SECRETS_ENCRYPTION_KEY
      delete process.env.SECRETS_ENCRYPTION_KEY
      const warmNoKey = await bridge(B1_LINE)
      process.env.SECRETS_ENCRYPTION_KEY = keyBefore
      check("R-07 NEGATIVE no signing key configured → no bridge, 0 legs (fail closed — never a fallback to a shared secret)", warmNoKey.r === false && warmNoKey.placed === 0, warmNoKey)
      const whisperParams = { To: B1_LINE, CallSid: "CA-agent-leg", From: TENANT_LINE }
      const wOk = warmUrl ? await postTwiml(warmRoute, warmUrl, whisperParams, null) : { status: null, body: "", threw: "no url" }
      check("R-07 POSITIVE CONTROL the valid per-call token is admitted: the agent hears the briefing built from the SIGNED claims and is offered press-1",
        wOk.status === 200 && /<Gather/.test(wOk.body) && /I have Ann Caller on the line about the Palm St listing/.test(wOk.body), wOk)
      const claimsOf = (over: Row = {}) => ({ b: B1, caller: "CA-caller-1", conf: "warm_CA-caller-1", vc: VC_WARM, to: B1_LINE, label: "Ann Caller", topic: "the Palm St listing", ...over })
      const tokUrl = (t: string | null, step = "whisper") => `${ORIGIN}/api/voice/twilio/whisper?step=${step}&token=${encodeURIComponent(String(t ?? ""))}`
      const expiredW = typeof wt.signWarmTransferToken === "function" ? await wt.signWarmTransferToken(claimsOf(), FROZEN - 11 * 60_000) : null
      const otherNumber = typeof wt.signWarmTransferToken === "function" ? await wt.signWarmTransferToken(claimsOf({ to: "+13055550777" })) : null
      const otherPurpose = typeof sc.signPurposeToken === "function" ? sc.signPurposeToken("voice-whisper-bridge-answer:v1", claimsOf(), { ttlSeconds: 300 }) : null
      const goodW = new URL(warmUrl || `${ORIGIN}/x?token=`).searchParams.get("token") ?? ""
      const flipped = goodW.replace(/^./, (ch) => (ch === "e" ? "f" : "e"))
      const results = {
        expired: await postTwiml(warmRoute, tokUrl(expiredW), whisperParams, null),
        otherNumber: await postTwiml(warmRoute, tokUrl(otherNumber), whisperParams, null),
        otherPurpose: await postTwiml(warmRoute, tokUrl(otherPurpose), whisperParams, null),
        tampered: await postTwiml(warmRoute, tokUrl(flipped), whisperParams, null),
        sharedRelay: await postTwiml(warmRoute, `${ORIGIN}/api/voice/twilio/whisper?step=whisper&token=relay-shared-SENTINEL&conf=warm_CA-caller-1&caller=CA-caller-1&b=${B1}`, whisperParams, null),
        sharedCron: await postTwiml(warmRoute, `${ORIGIN}/api/voice/twilio/whisper?step=whisper&token=cron-SENTINEL&conf=warm_CA-caller-1&caller=CA-caller-1&b=${B1}`, whisperParams, null),
      }
      check("R-07 NEGATIVE an EXPIRED token, one for ANOTHER number, one minted for another PURPOSE, a tampered one, and the raw old shared secrets (RELAY_SHARED_SECRET, CRON_SECRET) are each refused 404-silent",
        !!expiredW && !!otherNumber && !!otherPurpose && Object.values(results).every((x) => x.status === 404 && !/<Gather|<Dial/.test(x.body)), Object.fromEntries(Object.entries(results).map(([k, v]) => [k, v.status])))
      const otherTenantTok = typeof wt.signWarmTransferToken === "function" ? await wt.signWarmTransferToken(claimsOf({ b: B2 })) : null
      const joinParams = { To: B1_LINE, Digits: "1", CallSid: "CA-agent-leg" }
      const outcomeBefore = ((mem.tables.voice_calls ?? []) as Row[]).find((r) => r.id === VC_WARM)?.outcome ?? null
      await postTwiml(warmRoute, tokUrl(otherTenantTok, "join"), joinParams, null)
      const outcomeAfterForeign = ((mem.tables.voice_calls ?? []) as Row[]).find((r) => r.id === VC_WARM)?.outcome ?? null
      await postTwiml(warmRoute, tokUrl(goodW, "join"), joinParams, null)
      const outcomeAfterOwn = ((mem.tables.voice_calls ?? []) as Row[]).find((r) => r.id === VC_WARM)?.outcome ?? null
      check("R-07 NEGATIVE a token minted for ANOTHER tenant moves nothing of this tenant's (the call row keeps its outcome); POSITIVE CONTROL the call's own token marks it transferred",
        !!otherTenantTok && outcomeAfterForeign === outcomeBefore && outcomeAfterOwn === "warm_transferred", { outcomeBefore, outcomeAfterForeign, outcomeAfterOwn })
      const SHARED = /process\.env\.(?:RELAY_SHARED_SECRET|CRON_SECRET)\b/
      const WARM_FILES = ["lib/voice/warm-transfer.ts", "app/api/voice/twilio/whisper/route.ts", "lib/security/secret-crypto.ts", "lib/voice/whisper-bridge-status.ts", "app/api/twiml/whisper-bridge/route.ts"]
      check("R-07 POSITIVE no warm-transfer or whisper-bridge file reads RELAY_SHARED_SECRET or CRON_SECRET in code (comment-stripped source)", WARM_FILES.every((f) => code(f).length > 0 && !SHARED.test(code(f))), WARM_FILES.filter((f) => SHARED.test(code(f))))
      check("R-07 POSITIVE CONTROL the rule catches the old `RELAY_SHARED_SECRET ?? CRON_SECRET` shape, and only in code: the tombstone that names it is a comment",
        SHARED.test(stripComments("export function whisperToken(): string | null {\n  return process.env.RELAY_SHARED_SECRET ?? process.env.CRON_SECRET ?? null\n}")) && /CRON_SECRET/.test(raw("lib/voice/warm-transfer.ts")) && !/CRON_SECRET/.test(code("lib/voice/warm-transfer.ts")))
      const t0 = typeof sc.signPurposeToken === "function" ? sc.signPurposeToken("p:test", { a: "1" }, { ttlSeconds: 60, now: FROZEN }) : null
      check("R-07 POSITIVE (the ONE signer, pure) a token verifies for its purpose before expiry and for nothing else: not after expiry, not for another purpose, not with an hour-plus lifetime, not without a key",
        !!t0 && sc.verifyPurposeToken("p:test", t0, { now: FROZEN + 30_000 })?.a === "1" && sc.verifyPurposeToken("p:test", t0, { now: FROZEN + 61_000 }) === null
          && sc.verifyPurposeToken("p:other", t0, { now: FROZEN }) === null && sc.signPurposeToken("p:test", {}, { ttlSeconds: 3601 }) === null
          && (() => { const k = process.env.SECRETS_ENCRYPTION_KEY; delete process.env.SECRETS_ENCRYPTION_KEY; const none = sc.signPurposeToken("p:test", {}, { ttlSeconds: 60 }); process.env.SECRETS_ENCRYPTION_KEY = k; return none === null })())
    } finally {
      ;(globalThis as any).Date = RealDate
      restoreEnv("TWILIO_ACCOUNT_SID", envBefore.sid); restoreEnv("TWILIO_AUTH_TOKEN", envBefore.tok); restoreEnv("TWILIO_PHONE_NUMBER", envBefore.num)
      restoreEnv("RELAY_SHARED_SECRET", envBefore.relay); restoreEnv("CRON_SECRET", envBefore.cron)
      G.__E1.session = null
    }
  }

  // ═══ R2D-01 · A STAFF CLICK IS AN ATTESTATION, NOT THE PERSON'S CONSENT (+ the open-house walk-in box, the same family) ═══════
  section("R2D-01 (review, P0)  a staff-recorded entry is an ATTESTATION — it unlocks no AI or prerecorded-voice call, no auto-dialled call and no marketing text; a legacy row with no scope is no marketing permission; the open-house walk-in box staff tick is an attestation too — driven, every dial and send SIMULATED and counted")
  {
    const { mem, LA } = await listingDoor()
    const CO_U = id(), OTHER_U = id(), STAFF_U = id(), AG_OH = id(), OH = id()
    const C_ATT = id(), C_FLAG = id(), C_OLD = id(), C_LEG = id(), C_B2 = id(), C_WALK = id(), C_WALK2 = id()
    const dayOf = (ms: number) => new Date(ms).toISOString().slice(0, 10)
    // Relative to the run's own clock (never a calendar fixture): the day before, and two days after (clear of any UTC edge).
    const YESTERDAY = dayOf(NOW - DAY), LATER = dayOf(NOW + 2 * DAY)
    // The seat answering auth.getUser on the in-memory client (the panel's own sign-in read).
    Object.assign(mem, { auth: { getUser: async () => ({ data: { user: { id: CO_U, email: "seat@example.test", user_metadata: {} } }, error: null }) } })
    mem.tables.brokerages.push({ id: B2, name: "Other Realty" })
    mem.tables.users.push({ id: CO_U, brokerage_id: B1, user_type: "compliance_officer", deleted_at: null }, { id: OTHER_U, brokerage_id: B2, user_type: "compliance_officer", deleted_at: null })
    const person = (cid: string, brokerageId: string, phone: string, who: string, extra: Row = {}) =>
      contactRow(cid, brokerageId, { agent_id: null, phone, email: `${who.toLowerCase()}@example.test`, first_name: who, state: "FL", isa_reengage_allowed: true, ...extra })
    const unflagged = { tcpa_consent: false, tcpa_consent_date: null }
    mem.tables.contacts.push(
      person(C_ATT, B1, "+13055550141", "Ari", unflagged),
      person(C_FLAG, B1, "+13055550142", "Fern"),          // flagged true BEFORE this fix (an import, the old panel): the flag alone authorizes nothing
      person(C_OLD, B1, "+13055550143", "Olin"),
      person(C_LEG, B1, "+13055550144", "Lea"),
      person(C_B2, B2, "+13055550145", "Bea", unflagged),
      person(C_WALK, B1, "+13055550146", "Wes", unflagged),
      person(C_WALK2, B1, "+13055550147", "Wyn", unflagged),
    )
    const BOX = `By checking this box, you agree to receive calls, texts, emails, and direct mail from ${BRAND} and its agents regarding your real estate needs. Consent is not a condition of purchase. You may unsubscribe or opt out at any time.`
    mem.tables.contact_consent_events.push(
      // the row the OLD panel wrote on a staff click: the public box wording + "[recorded by staff]", source compliance_panel:, no scope
      { id: id(), brokerage_id: B1, contact_id: C_OLD, lead_id: null, consent_type: "tcpa", consent_text: `${BOX} [recorded by staff]`, consent_source: "compliance_panel:tcpa", consented: true, created_at: new Date(NOW - 3 * DAY).toISOString() },
      // a legacy row of the person's own (a web form before m889): it records no channel and no purpose
      { id: id(), brokerage_id: B1, contact_id: C_LEG, lead_id: null, consent_type: "tcpa", consent_text: `I agree to be contacted by ${BRAND} about my real estate needs.`, consent_source: "web_form:/contact", consented: true, channels: [], purposes: [], created_at: new Date(NOW - 3 * DAY).toISOString() },
    )
    mem.tables.ai_isa_call_batches = []
    mem.tables.ai_isa_calls = []
    mem.tables.open_house_events = [{ id: OH, brokerage_id: B1, agent_id: AG_OH, listing_id: LA, event_type: "open_house" }]
    mem.tables.open_house_attendees = []

    const tcpa = await tryLoad("app/actions/tcpa-compliance.ts")
    const vdb = await tryLoad("lib/ai-isa/voice-dial-batch.ts")
    const msg = await tryLoad("lib/providers/messaging/index.ts")
    const seam = await tryLoad("lib/contact-pipeline/staff-consent-attestation.ts")
    const ohk = await tryLoad("lib/kernel/open-house.ts")
    const sends = () => (G.__E1.smsSends ?? []).length
    const record = (input: Row) => drive(() => tcpa.recordContactConsentAction(input))
    const rowsOf = (cid: string | undefined) => consentRowsOf(mem, cid)
    const contactOf = (cid: string | undefined) => (mem.tables.contacts ?? []).find((c) => !!cid && c.id === cid)
    // The AI ISA dial batch, approved through its REAL approval (consent re-checked at approval time), with a COUNTED executor in
    // place of the vendor boundary — nothing is ever dialled.
    let dials = 0
    const executor = async (t: { contact_id: string }) => { dials++; return { contactId: t.contact_id, placed: true, voiceCallId: null } }
    const dialBatch = async (cid: string | undefined) => {
      const c = contactOf(cid), batchId = id(), before = dials
      mem.tables.ai_isa_call_batches.push({ id: batchId, brokerage_id: B1, status: "proposed", target_contacts: [{ contact_id: cid, name: c?.first_name ?? "", phone: c?.phone ?? "", propensity_score: 80 }], script: null, proposed_by_agent_id: null })
      const res = (await drive(() => vdb.approveIsaDialBatch({ batchId, brokerageId: B1, approverUserId: CO_U, executor }, mem))).r as any
      return { dialed: dials - before, ok: res?.ok ?? null, dropped: res?.droppedForConsent ?? null, err: res?.error ?? vdb.__err ?? null }
    }
    const campaignText = async (cid: string | undefined) => {
      const before = sends()
      const r = (await drive(() => msg.sendSMS({ to: contactOf(cid)?.phone, message: "New listings this week", contactId: cid, brokerageId: B1, channelPurpose: "campaign" }))).r as any
      // The ONE gate's own log row for this send (what it decided), quoted beside the count.
      const gate = ((mem.tables.outbound_message_compliance_log ?? []) as Row[]).filter((x) => x.contact_id === cid && x.channel === "sms").at(-1)
      return { blocked: r?.blocked ?? null, blockReason: r?.blockReason ?? null, sent: sends() - before, gate: gate ? `${gate.decision}${gate.block_reason ? `:${gate.block_reason}` : ""}` : null, error: r?.error ?? null }
    }
    const textPassedConsent = (t: { blocked: unknown; blockReason: unknown }) => t.blocked !== true || t.blockReason === "quiet_hours"
    const aiVoice = async (cid: string | undefined) => (await drive(() => g14Rcc.phoneConsentEvidenced(mem, { brokerageId: B1, contactId: cid, channel: "voice", artificialVoice: true, phone: contactOf(cid)?.phone ?? null }))).r
    const decide = async (cid: string | undefined, channel: string, promotional: boolean, artificialVoice = false) => {
      const d = (await drive(() => g14Rcc.readPromotionalContactDecision(mem, { brokerageId: B1, contactId: cid, channel, purpose: "market_updates", promotional, artificialVoice, phone: contactOf(cid)?.phone ?? null }))).r as any
      return d ? { allowed: d.allowed, basis: d.basis, evidence: d.evidence } : null
    }

    // ── 1 · the panel's "consented" is an ATTESTATION ──
    const att = await record({ contactId: C_ATT, consented: true, obtainedHow: "verbal_on_phone", obtainedOn: YESTERDAY, note: "called back after the open house" })
    const attRow = rowsOf(C_ATT).at(-1)
    const claim = attRow?.evidence?.attestation
    check("R2D NEGATIVE (driven, red on today's head) recordContactConsentAction(consented:true) records a STAFF ATTESTATION — the contact's flag is NOT set; the row names no channel and no purpose; its source is the seam's basis; its claim names the seat, the seat's role, how and when the person agreed; its wording is what staff stated, never the public check-box text",
      (att.r as any)?.success === true && (att.r as any)?.recorded === "attestation" && contactOf(C_ATT)?.tcpa_consent === false && !!attRow && attRow.consented === true && attRow.consent_source === "staff_attestation"
        && claim?.basis === "staff_attestation" && claim?.attestedByUserId === CO_U && claim?.attestedByRole === "compliance_officer" && claim?.obtainedHow === "verbal_on_phone" && claim?.obtainedOn === YESTERDAY && claim?.door === "compliance_panel"
        && (attRow.channels ?? []).length === 0 && (attRow.purposes ?? []).length === 0 && /^STAFF ATTESTATION, not the person's own consent record/.test(String(attRow.consent_text)) && !/By checking this box/i.test(String(attRow.consent_text)),
      { r: att.r, threw: att.threw, flag: contactOf(C_ATT)?.tcpa_consent, attRow })
    check("R2D POSITIVE the staff member is told, in words, what recording does and does not unlock",
      /unlocks nothing that needs the person's own consent/.test(String((att.r as any)?.notice)) && /no AI or prerecorded-voice calls/.test(String((att.r as any)?.notice)) && /no marketing texts or calls/.test(String((att.r as any)?.notice)), (att.r as any)?.notice ?? att.r)
    const dAtt = await dialBatch(C_ATT)
    check("R2D NEGATIVE (driven, red on today's head) after recordContactConsentAction(consented:true) the AI ISA dial batch dials 0 for that contact (counted executor)",
      dAtt.dialed === 0 && dAtt.ok === true && dAtt.dropped === 1, dAtt)
    const tAtt = await campaignText(C_ATT)
    check("R2D NEGATIVE (driven, red on today's head) after recordContactConsentAction(consented:true) a promotional text sends 0 — refused no_consent, every SMS adapter SIMULATED and counted",
      tAtt.blocked === true && tAtt.blockReason === "no_consent" && tAtt.sent === 0, tAtt)

    // ── 2 · how and when are required ──
    const n0 = rowsOf(C_ATT).length
    const bad = [
      await record({ contactId: C_ATT, consented: true, obtainedOn: YESTERDAY }),
      await record({ contactId: C_ATT, consented: true, obtainedHow: "signed_paper_form" }),
      await record({ contactId: C_ATT, consented: true, obtainedHow: "signed_paper_form", obtainedOn: LATER }),
      await record({ contactId: C_ATT, consented: true, obtainedHow: "they_seemed_keen", obtainedOn: YESTERDAY }),
    ]
    check("R2D NEGATIVE (driven, red on today's head) how and when are REQUIRED — no method, no date, a future date or an unknown method is refused in words and writes nothing",
      bad.every((x) => (x.r as any)?.success === false && typeof (x.r as any)?.error === "string") && rowsOf(C_ATT).length === n0 && contactOf(C_ATT)?.tcpa_consent === false,
      bad.map((x) => x.r ?? x.threw))

    // ── 3 · the ONE decision, on a contact already flagged — even an attestation that names a signed form unlocks nothing ──
    const fl = await record({ contactId: C_FLAG, consented: true, obtainedHow: "signed_paper_form", obtainedOn: YESTERDAY, artifactRef: "scan-0412.pdf" })
    const flRow = rowsOf(C_FLAG).at(-1)
    const avF = await aiVoice(C_FLAG), dF = await dialBatch(C_FLAG), tF = await campaignText(C_FLAG), decF = await decide(C_FLAG, "sms", true), decFV = await decide(C_FLAG, "voice", false, true)
    check("R2D NEGATIVE (driven, red on today's head) a contact ALREADY flagged (an import, the old panel) whose only record is a staff attestation — one naming a SIGNED form included (a counsel question; refused today) — is refused by the ONE decision: no AI call, the dial batch dials 0, a promotional text sends 0, and the decision names the attestation",
      (fl.r as any)?.success === true && flRow?.evidence?.attestation?.artifactRef === "scan-0412.pdf" && contactOf(C_FLAG)?.tcpa_consent === true
        && avF === false && dF.dialed === 0 && tF.blockReason === "no_consent" && tF.sent === 0 && decF?.allowed === false && decF?.basis === "staff_attestation" && decFV?.allowed === false && decFV?.basis === "staff_attestation",
      { fl: fl.r ?? fl.threw, ref: flRow?.evidence?.attestation?.artifactRef, avF, dF, tF, decF, decFV })
    const avO = await aiVoice(C_OLD), tO = await campaignText(C_OLD), decO = await decide(C_OLD, "sms", true)
    check("R2D NEGATIVE (driven, red on today's head) a row the OLD panel wrote (the box wording + '[recorded by staff]', source compliance_panel:) is weighed as the attestation it was: no AI call, no promotional text",
      avO === false && tO.blockReason === "no_consent" && tO.sent === 0 && decO?.allowed === false && decO?.basis === "staff_attestation", { avO, tO, decO })

    // ── 4 · a legacy row with no scope ──
    const avL = await aiVoice(C_LEG), tL = await campaignText(C_LEG), decLV = await decide(C_LEG, "voice", false, true), decLP = await decide(C_LEG, "sms", true)
    check("R2D NEGATIVE (driven, red on today's head) a legacy row with EMPTY channels and purposes never passes an artificial voice, and is no marketing permission — 'no scope recorded' refuses, it does not defer to the flag",
      avL === false && decLV?.allowed === false && decLV?.basis === "artificial_voice_not_consented" && decLP?.allowed === false && decLP?.basis === "no_scope_recorded" && tL.blockReason === "no_consent" && tL.sent === 0,
      { avL, decLV, decLP, tL })
    const decLN = await decide(C_LEG, "sms", false)
    check("R2D POSITIVE CONTROL the same legacy row still answers a NON-promotional text with its evidence — the rule narrows marketing and the AI voice, it does not erase the person's record",
      decLN?.allowed === true && decLN?.evidence === "consent_record", decLN)

    // ── 5 · the person's own scoped consent, through the form door ──
    await inquire(LA, "Tex", "+13055550155", { sms: true, voice: true })
    const texId = contactBy(mem, "Tex")?.id
    freshen(contactOf(texId)); if (contactOf(texId)) contactOf(texId)!.isa_reengage_allowed = true
    const avT = await aiVoice(texId), dT = await dialBatch(texId), tT = await campaignText(texId)
    check("R2D POSITIVE (driven) the person's OWN scoped consent, captured through the form door (the text and call boxes — the call box names an AI voice), passes: the AI call is evidenced, the dial batch dials 1 (counted), a promotional text passes consent",
      avT === true && dT.dialed === 1 && textPassedConsent(tT), { avT, dT, tT, flag: contactOf(texId)?.tcpa_consent, rows: rowsOf(texId).map((e) => ({ ch: e.channels, src: e.consent_source })) })
    const sh = await record({ contactId: texId, consented: true, obtainedHow: "verbal_in_person", obtainedOn: YESTERDAY })
    const avT2 = await aiVoice(texId), dT2 = await dialBatch(texId)
    check("R2D POSITIVE CONTROL a later staff attestation never SHADOWS the person's own consent — it is set aside, and their own record still governs",
      (sh.r as any)?.success === true && avT2 === true && dT2.dialed === 1, { sh: sh.r ?? sh.threw, avT2, dT2 })

    // ── 6 · a staff-recorded opt-out ──
    const optOut = await record({ contactId: texId, consented: false, note: "asked us to stop" })
    const outRow = rowsOf(texId).at(-1)
    const avX = await aiVoice(texId), dX = await dialBatch(texId), tX = await campaignText(texId)
    check("R2D POSITIVE (driven) a staff-recorded OPT-OUT suppresses at once: it keeps its origin (compliance_panel:tcpa), clears the flag, its wording says what it is — and the AI call, the dial batch and a promotional text all stop",
      (optOut.r as any)?.success === true && outRow?.consented === false && outRow?.consent_source === "compliance_panel:tcpa" && contactOf(texId)?.tcpa_consent === false
        && /^STAFF-RECORDED OPT-OUT/.test(String(outRow?.consent_text)) && !/By checking this box/i.test(String(outRow?.consent_text)) && avX === false && dX.dialed === 0 && tX.blocked === true && tX.sent === 0,
      { r: optOut.r ?? optOut.threw, outRow, flag: contactOf(texId)?.tcpa_consent, avX, dX, tX })

    // ── 7 · another tenant's contact ──
    const nAll = (mem.tables.contact_consent_events ?? []).length
    const cross = await record({ contactId: C_B2, consented: true, obtainedHow: "signed_paper_form", obtainedOn: YESTERDAY })
    check("R2D NEGATIVE (driven) another tenant's contact is refused in words and nothing is written (already held on today's head — kept as a regression, not claimed as red)",
      (cross.r as any)?.success === false && /not found in this brokerage/i.test(String((cross.r as any)?.error)) && (mem.tables.contact_consent_events ?? []).length === nAll && contactOf(C_B2)?.tcpa_consent === false, cross.r ?? cross.threw)

    // ── 8 · one recogniser, read by every place that must tell an attestation from the person's own consent ──
    const isAtt = typeof seam.isStaffAttestationRow === "function" ? seam.isStaffAttestationRow : null
    check("R2D POSITIVE (pure, the seam's ONE recogniser) the claim on the evidence, the claim's basis as source and the old panel's source are attestations; a withdrawal and the person's own form row are not",
      !!isAtt && isAtt({ consented: true, consent_source: "x", evidence: { attestation: { basis: "staff_attestation" } } }) && isAtt({ consented: true, consent_source: "staff_attestation" }) && isAtt({ consented: true, consent_source: "compliance_panel:tcpa" })
        && !isAtt({ consented: false, consent_source: "compliance_panel:tcpa" }) && !isAtt({ consented: true, consent_source: "web_form:/contact", evidence: { consent_box: "marketing_sms" } }),
      seam.__err ?? "isStaffAttestationRow not exported")
    check("R2D POSITIVE the decision, the identity-inferred send rule and the audit trail each read THAT recogniser (comment-stripped source) — no second spelling",
      /isStaffAttestationRow\(/.test(code("lib/kernel/compliance/require-contact-consent.ts")) && /isStaffAttestationRow\(/.test(code("lib/kernel/compliance/check-suppression.ts")) && /isStaffAttestationRow\(/.test(code("app/dashboard/admin/compliance/tcpa/page.tsx"))
        && !/function\s+isStaffAttestationRow/.test(code("lib/kernel/compliance/require-contact-consent.ts")))
    const panel = await renderHtml(await tryLoad("app/dashboard/admin/compliance/tcpa/consent-panel.tsx"), "ConsentPanel", { initialMissing: [{ id: C_ATT, name: "Ari Person", phone: "+13055550141" }] })
    check("R2D POSITIVE (rendered) the panel says what it records — 'Record attestation', how they agreed, the date — and what it does not unlock; the old 'Record consent' is gone",
      /Record attestation/.test(panel.html) && /How did they agree\?/.test(panel.html) && /type="date"/.test(panel.html) && /unlocks nothing that needs the person/.test(panel.html) && /no AI or prerecorded-voice calls/.test(panel.html) && !/Record (express )?consent/.test(panel.html),
      panel.err ?? panel.html.slice(0, 400))

    // ── 9 · the open-house walk-in box (reported by 159A0 and 159T) ──
    const walk = (cid: string, box: boolean) => drive(() => ohk.createOpenHouseAttendeeFromContact({ open_house_id: OH, contact_id: cid, brokerage_id: B1, first_name: "Wes", last_name: "Walker", email: `${cid.slice(0, 6)}@example.test`, phone: "(305) 555-0146", tcpa_consent: box, attested_by_user_id: STAFF_U }))
    const w1 = await walk(C_WALK, true)
    const a1 = (mem.tables.open_house_attendees ?? []).find((a) => a.contact_id === C_WALK)
    check("OH NEGATIVE (driven, red on today's head) the walk-in box STAFF tick on the visitor's behalf is an ATTESTATION: the attendee row's tcpa_consent is FALSE, and the staff member's statement rides the notes through the ONE seam — which seat, which door, 'NOT the person's consent'",
      (w1.r as any)?.success === true && !!a1 && a1.tcpa_consent === false && /\[staff attestation \d{4}-\d{2}-\d{2} via open_house_walk_in\]/.test(String(a1.notes)) && String(a1.notes).includes(`user ${STAFF_U}`) && /NOT the person's consent/.test(String(a1.notes)),
      { r: w1.r, threw: w1.threw, a1, err: ohk.__err })
    const w2 = await walk(C_WALK2, false)
    const a2 = (mem.tables.open_house_attendees ?? []).find((a) => a.contact_id === C_WALK2)
    check("OH POSITIVE CONTROL an unticked box: the check-in is recorded, no number is kept on it and no attestation is written",
      (w2.r as any)?.success === true && !!a2 && a2.tcpa_consent === false && a2.phone === null && !/staff attestation/.test(String(a2.notes ?? "")), { r: w2.r, a2 })
    const ohAction = code("app/actions/open-house-kernel.ts"), ohClient = code("app/dashboard/open-houses/open-houses-client.tsx"), kiosk = code("app/api/open-house/attend/route.ts")
    check("OH POSITIVE the action names the SESSION's seat as the attester; the form's words say it is the staff member's statement and what it does not unlock; the VISITOR's own box stays the kiosk's, recorded with the wording it shows (comment-stripped source)",
      /attested_by_user_id:\s*scoped\.scope\.actingUserId/.test(ohAction) && /\{STAFF_ATTESTATION_LIMIT\}/.test(ohClient) && !/gave permission to be called or texted/.test(ohClient)
        && /doorText\s*=\s*buildConsentText\(/.test(kiosk) && /text:\s*doorText/.test(kiosk) && !/KIOSK_CONSENT_TEXT\s*=/.test(kiosk))
  }

  console.log(`\n${passed} passed, ${failed} failed`)
  console.log(failed === 0 ? "WAVE159_E1_PASS" : "WAVE159_E1_FAIL")
  if (failed) for (const f of fails) console.log(`  FAILED: ${f}`)
  console.log("\nBLIND SPOTS: the banner's browser behaviour (cookie written on a click, reopen on #cookie-choices, focus) is judged from comment-stripped source plus the pure decision it calls — no DOM runs here; the opt-in region is a time-zone heuristic, not a location; the in-memory client has no row security, CHECK, FK or NOT NULL, so a live NOT NULL on an identifier column would surface only as the sweep's reported refusal; the retention sweep is driven against the product's effective-day constant plus offsets, and on the real clock only for 'answers ok'; the scan door's first request can precede any banner (no cookie → the notice default, the W152 minimized signal only); the phone census reads source for a tel input and cannot see a phone field built by a component it does not name; TCPA sufficiency of every wording is counsel's call — drafts are judged for shape and HELD status only; the platform action ran with its public-door limiter on the in-memory client; the audience-upload runner itself is not driven (it posts to Meta) — its lead-row gate is judged from comment-stripped source beside the pure gate it calls; the pixel's three expiry lines are executed in isolation, not the whole pasted script on a real page; the chat notice is rendered for the shared component and found under each widget header in source — neither whole widget is rendered (both open live chat / video sessions on mount). G159-14: the live REQUIRED service box (c15:2026-11-01) is the bundled shape the owner forbids and is OWNER-HELD, not fixed — its notice replacement is held; the live call box's missing frequency and stop instruction is OWNER-HELD likewise; the Functional category has no off switch (a counsel question); the evidence rule is enforced at the ONE TCPA gate, so a sender that texts or dials around sendSMS / placeCall (the warm-transfer bridge, the showing notice to a listing agent) or a planner that reads the flag to CHOOSE a channel is listed CROSS-LANE in the report, not censused here; the suppression checks drive the list's writer and reader, not the inbound STOP webhook; the pre-check census reads comment-stripped source of the inventory's .tsx surfaces; live counts of flagged contacts are in the report as LIVE READs and never asserted here. FOLLOW-UP 4 / R-04 / R-07: no verified-for-calls staff line exists anywhere in the schema, so the production door ALWAYS refuses and every bridged-call positive is driven past a STAND-IN verified line through the chokepoint's one seam (a source rule proves no product caller names it); the clock is frozen inside the block; the Twilio adapter and the connector gateway are SIMULATED and counted, so a real Twilio's own refusals, its caller-ID verification and its actual signature on a live URL are not exercised (the signature is the real HMAC computed by the product's own function); the sweep reads comment-stripped app/ and lib/ for placeCall( / <Dial / twimlTransfer( / redirectLiveCallToDial( / twimlJoinConference( and cannot see a dial built from another primitive (a raw REST POST to Calls.json through callConnector is caught only where the base door's shape is driven); the 'another tenant's contact' and 'a lead id' refusals already held at base and are kept as regressions, not claimed as red. R2D-01: the dial batch is driven through its REAL approval (consent re-checked there) with a counted executor in place of the vendor boundary, so the proposal's hot-list ranking is not exercised; the identity-inferred send rule's reading of the recogniser is judged from comment-stripped source beside the pure recogniser, not driven; the audit trail's label is judged from source, the panel is rendered; whether a staff attestation backed by a SIGNED form may ever count as prior express written consent is a COUNSEL question — refused today, asserted as refused; the open-house walk-in is driven at the kernel writer (every caller is a staff seat) and the action's threading of the session's seat is judged from source; 'another tenant's contact' already held on today's head and is a regression, not red. FOLLOW-UP 3: the four screens are driven at their LOADERS (the ledger generator, the cockpit runner, the moments conductor, the review-ask service); the ledger page / CSV cell and the steer-my-day card are judged from comment-stripped source, not rendered; the moments' own 'consent not loaded' words are reached by a refusal switched on from inside the arbiter's decision (a record readable when the channels are weighed and refused at delivery) — refused throughout, the arbiter retries the moment and nothing is claimed; the review-ask service's positive is proven by the text reaching the SIMULATED provider adapter for that number; customer-360 and the cron's review ask are driven, and the other sites of the I3 static list stay source-only (each named in the report with the reason).")
  process.exit(failed === 0 ? 0 : 1)
}

main().catch((e) => { console.error(e); console.log(`\n${passed} passed, ${failed + 1} failed\nWAVE159_E1_FAIL`); process.exit(1) })
