#!/usr/bin/env tsx
import "./logo-fetch-stub" // FIXTURE MOVED (OI-W160-13): the fixture logo stands for a readable image object in our bucket (sandbox storage, nothing fetched)
/**
 * scripts/wave159-e2-guard.ts — WAVE 159, lane 159E2: a working unsubscribe / preference link in every marketing email;
 * transactional mail classified by its primary purpose and never suppressed by a marketing opt-out.
 *
 * Drives the REAL product entrypoints — lib/providers/dispatch.ts dispatchEmail (every gate, the action ledger, the assembler)
 * and app/api/unsubscribe/route.ts GET / POST — on scripts/in-memory-supabase.ts. Seams (registerHooks, never a patched product
 * file): the service client → the in-memory world; the provider adapter (lib/providers/messaging sendEmail / sendSMS) → a
 * counter that records what would have gone on the wire; server-only / next/cache / next/headers / the kernel emitter; fetch
 * throws (no network, no provider, no model). SECRETS_ENCRYPTION_KEY is a TEST key set in this process only (the signed-link
 * seam); it is never a real key.
 *
 * T-cases (the directive's acceptance tests 49, 50, 51, 53, 56) and the footer rule:
 *   FOOTER  every marketing email carries the sender, its postal address, a no-login link and RFC 8058 one-click — or is refused.
 *   T49     an opt-out binds every marketing variant (newsletter by id and by address, drip, review ask, alert, touchpoint, update).
 *   T50     a verified transactional email is not suppressed by a marketing opt-out; a promo inside one makes it marketing.
 *   T51     the opt-out needs no login: GET never writes, one-click POST works, idempotent, one answer for every invalid link.
 *   T53     a duplicate marketing send is reconciled by its idempotency key: one provider call.
 *   T56     review requests are neutral: no sentiment gating in the copy screen or the channel choice.
 *   OWNER (resume 2026-12-07, G159-14 e-mail part + OC-21 + OC-13): the platform's own email carries the platform's identity, never
 *           a tenant's; an opt-out binds whoever publishes; the office imprint beside an office's License #; the platform's own
 *           follow-up ladder carries the full footer or does not go.
 *
 * RED AT BASE: W159E2_ROOT=<base tree> runs the same checks against the base commit (an address-only newsletter went out with
 * no footer and no List-Unsubscribe; a transactional notice to an opted-out contact was refused; a duplicate sent twice).
 * Never writes inside the repo. Ends with `N passed, M failed`, WAVE159_E2_PASS / WAVE159_E2_FAIL, then BLIND SPOTS.
 */
import { existsSync, readFileSync, statSync } from "node:fs"
import { join } from "node:path"
import { pathToFileURL } from "node:url"
import { registerHooks } from "node:module"
import { randomUUID } from "node:crypto"
import { stripComments, blankStrings } from "./strip-comments"
import { memSupabase, type MemClient, type Row } from "./in-memory-supabase"
// PROOF REACH (lane 159U): this guard loads lib/providers/campaign-purpose.ts at runtime (load() below), so the static import graph cannot see it; this
// erased type-only import states the dependency (no runtime effect) so scripts/opposite-missing-census.ts counts PROMOTIONAL_BLOCK_ATTR as read by a proof.
import type {} from "../lib/providers/campaign-purpose"

const ROOT = process.env.W159E2_ROOT || process.cwd()
let passed = 0, failed = 0
const fails: string[] = []
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; console.log(`  ✓ ${name}`) } else { failed++; fails.push(name); console.log(`  ✗ ${name}${detail !== undefined ? `\n      ${JSON.stringify(detail)?.slice(0, 700)}` : ""}`) }
}
const section = (s: string) => console.log(`\n═══ ${s} ═══`)
const raw = (f: string) => { const p = join(ROOT, f); return existsSync(p) ? readFileSync(p, "utf8") : "" }

// ── the seams ────────────────────────────────────────────────────────────────────────────────────────────────────────────────
const TEST_SIGNING_KEY = "59e259e259e259e259e259e259e259e259e259e259e259e259e259e259e259e2" // a TEST key for this process only
process.env.SECRETS_ENCRYPTION_KEY = TEST_SIGNING_KEY
delete process.env.SECRETS_ENCRYPTION_KEY_PREVIOUS
delete process.env.NEXT_PUBLIC_APP_URL
for (const k of ["SENDGRID_API_KEY", "TWILIO_ACCOUNT_SID", "TWILIO_AUTH_TOKEN", "NEXT_PUBLIC_SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY"]) delete process.env[k]
const G = globalThis as any
G.__E2 = { mem: null as MemClient | null, sent: [] as Row[], ip: "10.159.0.1", sessionAsked: 0 }
G.fetch = async () => { throw new Error("no network in the 159E2 guard") }
process.on("unhandledRejection", () => { /* fire-and-forget echoes (usage log, outcome claim) — fatal to nothing */ })

const BY_SPEC: Record<string, string> = {
  "server-only": "export {}",
  "next/cache": "export function revalidatePath(){}; export function revalidateTag(){}; export function unstable_noStore(){}; export function unstable_cache(f){ return f }",
  "next/headers": "export async function headers(){ return new Map([['x-forwarded-for', globalThis.__E2.ip]]) }; export async function cookies(){ return { get(){}, getAll(){ return [] }, set(){}, delete(){} } }",
  "@/lib/supabase/service": "export function createServiceClient(){ return globalThis.__E2.mem }; export const createClient = createServiceClient",
  // A SESSION IS NEVER AVAILABLE: anything that asks for one is counted (T51 — the opt-out must not need a login).
  "@/lib/supabase/server": "export async function createClient(){ globalThis.__E2.sessionAsked++; throw new Error('no session in the 159E2 guard') }; export const createServerClient = createClient",
  "@/lib/kernel/emit": "export function isKernelEventValue(){ return true }; export async function emitKernelEvent(){ return { inserted: false, lifecycleEventId: null, fanOutOk: true, error: null } }; export function asWriteResult(){ return { data: null, error: null } }",
  "@/lib/kernel/notification-engine": "export async function processKernelEvent(){}",
  "@/lib/providers/messaging": "export async function sendEmail(p){ const s = globalThis.__E2.sent; s.push(p); return { success: true, provider: 'sendgrid', providerMessageId: 'msg-' + s.length } }; export async function sendSMS(){ return { success: false, error: 'no sms in the 159E2 guard' } }",
}
const dataUrl = (c: string) => `data:text/javascript,${encodeURIComponent(c)}`
function aliasPath(rel: string): string | null {
  for (const c of [rel, `${rel}.ts`, `${rel}.tsx`, `${rel}/index.ts`, `${rel}/index.tsx`]) {
    const p = join(ROOT, c)
    if (existsSync(p) && !statSync(p).isDirectory()) return p
  }
  return null
}
// FIXTURE MOVED (wave 160 F7): the sending account has authenticated the tenant's domain (the provider's domain list, faked).
BY_SPEC["@/lib/kernel/email-deliverability"] = `export * from "${pathToFileURL(join(ROOT, "lib/kernel/email-deliverability.ts")).href}"; export async function listAuthenticatedSenderDomains(){ return new Set(["harborrealty.test"]) }`
registerHooks({
  resolve(spec: string, ctx: any, next: any) {
    if (BY_SPEC[spec] !== undefined) return { url: dataUrl(BY_SPEC[spec]), shortCircuit: true }
    const aliased = spec.startsWith("@/") ? aliasPath(spec.slice(2)) : null
    return aliased ? { url: pathToFileURL(aliased).href, shortCircuit: true } : next(spec, ctx)
  },
})
const load = async (p: string): Promise<any> => { const f = join(ROOT, p); if (!existsSync(f)) return {}; return import(pathToFileURL(f).href) }
const REAL = { warn: console.warn, error: console.error, log: console.log }
// Type-level only: a callback that returns `any` (a dynamically imported module) inferred T as unknown through `() => Promise<T>`.
const quiet = async <T>(fn: () => Promise<T> | T): Promise<Awaited<T>> => {
  if (process.env.W159E2_DEBUG) return await fn()
  console.warn = () => {}; console.error = () => {}; console.log = () => {}
  try { return await fn() } finally { console.warn = REAL.warn; console.error = REAL.error; console.log = REAL.log }
}
async function drive<T>(fn: () => Promise<T> | T): Promise<{ r: Awaited<T> | undefined; threw: string | null }> {
  try { return { r: await quiet(fn), threw: null } } catch (e) { return { r: undefined, threw: (e as Error)?.message ?? String(e) } }
}

// ── the world ────────────────────────────────────────────────────────────────────────────────────────────────────────────────
const id = () => randomUUID()
const B = id(), B_BARE = id(), B_NOLIC = id(), U = id(), U_OFFICE = id(), OFFICE = id()
// agents.id and users.id are DISJOINT (CLAUDE.md §3): AG_OFFICE is U_OFFICE's agents row in tenant B; AG_X is ANOTHER tenant's
// agent (B_BARE), whose person U_X has a perfectly usable address — the campaign sender must never borrow it.
const AG_OFFICE = id(), AG_X = id(), U_X = id()
// 159E2 resume (OC-21): platform STAFF whose home brokerage is B (a delivery key only); a second staffer; an office with a License #
// but no legal name / DBA (the office-imprint negative) and its agent.
const U_STAFF = id(), U_STAFF2 = id(), OFFICE_NONAME = id(), U_NONAME = id(), AG_NONAME = id()
const STAFF_SIGNATURE = "Sam Staff | Broker Associate, Harbor Realty", TENANT_BRAND_SIGNATURE = "Harbor Realty - your Gulf Coast home team"
const PLATFORM_LEGAL = "VIP Agents AI, Inc.", PLATFORM_POSTAL = "500 Platform Way, Suite 9, Austin, TX 78701"
const AGENT_MAIL = "jordan.agent@harborrealty.test", OTHER_AGENT_MAIL = "x.agent@barerealty.test", TENANT_SENDER = "news@harborrealty.test"
const C1 = id(), C2 = id(), C3 = id(), C4 = id(), C5 = id(), L1 = id()
const TOK = { [C1]: id(), [C2]: id(), [C3]: id(), [C4]: id(), [C5]: id() } as Record<string, string>
const mail = (cid: string) => `p-${cid.slice(0, 8)}@example.test`
function contact(cid: string, brokerageId = B, extra: Row = {}): Row {
  return {
    id: cid, contact_id: id(), brokerage_id: brokerageId, first_name: "Pat", last_name: "Client", email: mail(cid), phone: `+1305555${cid.replace(/\D/g, "").slice(0, 4).padEnd(4, "0")}`,
    unsubscribe_token: TOK[cid] ?? null, tcpa_consent: true, dnc_status: false, state: "GA", email_opt_out: false, email_unsubscribed: false,
    sms_opt_out: false, opt_out_channels: [], status: "active", ...extra,
  }
}
function world(extra: Partial<Parameters<typeof memSupabase>[1]> = {}): MemClient {
  const mem = memSupabase({
    brokerages: [
      // FIXTURE MOVED (wave 160 F7): the sender's domain is on the brokerage's own record — a configured address is no longer enough.
      { id: B, name: "Harbor Realty", email: "office@harborrealty.test", dba: null, address: "100 Harbor Blvd", address_line2: "Suite 2", city: "Destin", state: "FL", zip: "32541", license_number: "CQ1001234", license_state: "fl", logo_url: "https://cdn.example.test/logo.png" },
      { id: B_BARE, name: "Bare Realty", dba: null, address: null, city: null, state: null, zip: null, logo_url: "https://cdn.example.test/logo.png" },
      // An address and a name on file, but NO License # (and no office that holds one).
      { id: B_NOLIC, name: "Unlicensed Listing Co", dba: null, address: "9 Gulf Way", address_line2: null, city: "Navarre", state: "FL", zip: "32566", license_number: null, license_state: null, logo_url: "https://cdn.example.test/logo.png" },
    ],
    users: [{ id: U, email_signature: null }, { id: U_OFFICE, email: AGENT_MAIL, email_signature: null, location_id: OFFICE }, { id: U_X, email: OTHER_AGENT_MAIL, email_signature: null },
      { id: U_STAFF, brokerage_id: B, platform_role: "marketing", email_signature: `<p>${STAFF_SIGNATURE}</p>` }, { id: U_STAFF2, brokerage_id: B, platform_role: "admin", email_signature: null },
      { id: U_NONAME, brokerage_id: B, email_signature: null, location_id: OFFICE_NONAME }],
    teams: [], team_members: [], brokerage_brand_settings: [],
    // The office tier (resolveBrandContext): an agent of tenant B who sits in an office holding its OWN License #, and who has a
    // personal license too — the footer carries the OFFICE's line (the brokerage of record), never the agent's.
    agents: [
      { id: AG_OFFICE, user_id: U_OFFICE, brokerage_id: B, location_id: OFFICE, license_number: "SL7770001", license_state: "FL" },
      { id: AG_X, user_id: U_X, brokerage_id: B_BARE, location_id: null, license_number: null, license_state: null },
      { id: AG_NONAME, user_id: U_NONAME, brokerage_id: B, location_id: OFFICE_NONAME, license_number: null, license_state: null },
    ],
    locations: [{ id: OFFICE, brokerage_id: B, name: "Navarre Office", legal_name: "Harbor Realty of Navarre LLC", dba: null, license_number: "CQ2005678", license_state: "FL", brand_overrides: {}, status: "active" },
      // An office holding its own License # with NO legal name and NO DBA (only the internal label `name`, which is not an imprint).
      { id: OFFICE_NONAME, brokerage_id: B, name: "Pensacola desk", legal_name: null, dba: null, license_number: "CQ3009999", license_state: "FL", brand_overrides: {}, status: "active" }],
    contacts: [contact(C1), contact(C2), contact(C3), contact(C4), contact(C5), contact(id(), B_BARE)],
    leads: [{ id: L1, brokerage_id: B, email: "lead-one@example.test", phone: null, phone_digits: null, contact_id: null, opt_out_channels: [], email_opt_out: false, status: "new" }],
    contact_suppression_list: [], platform_suppression_list: [], contact_consent_events: [], agent_action_ledger: [],
    // The platform's own records (OC-21): its brand kit (the sender identity on its email) and its prospective subscribers.
// FIXTURE MOVED (legal r4 P1): the company's legal name is its LEGAL RECORD (platform_settings.legal_record), never the brand kit.
    platform_settings: [{ id: id(), product_brand: { name: "VIP Agents", postalAddress: PLATFORM_POSTAL }, legal_record: { legalEntityName: PLATFORM_LEGAL } }],
    platform_prospects: [], platform_reception_calls: [], superadmin_audit_log: [],
    // Both tenants pay (the subscription half of the egress pre-flight is not under test here).
    subscriptions: [B, B_BARE, B_NOLIC].map((b) => ({ id: id(), brokerage_id: b, status: "active", trial_end: null, created_at: new Date().toISOString(), updated_at: new Date().toISOString() })),
  }, { uuidIds: true, stampCreatedAt: true, unique: { agent_action_ledger: [["idempotency_key"]] }, ...extra })
  G.__E2.mem = mem
  G.__E2.sent = []
  return mem
}
const sentCount = () => (G.__E2.sent as Row[]).length
const lastSent = () => (G.__E2.sent as Row[])[sentCount() - 1] as Row | undefined
let ipN = 1
const nextIp = () => { G.__E2.ip = `10.159.${Math.floor(ipN / 250)}.${(ipN++ % 250) + 1}` }

async function main() {
  console.log(`  root: ${ROOT}`)
  const D = await load("lib/providers/dispatch.ts")
  const CP = await load("lib/providers/campaign-purpose.ts")
  const ROUTE = await load("app/api/unsubscribe/route.ts")
  const S = await load("lib/kernel/compliance/check-suppression.ts")
  // A marked promotional block, as a template author writes one (the attribute is the product's contract; at base it is absent,
  // so the block carries no marker and the base classifier — which does not exist — cannot see it either).
  const promoBlock = (inner: string) => CP.PROMOTIONAL_BLOCK_ATTR ? `<div ${String(CP.PROMOTIONAL_BLOCK_ATTR)}="1">${inner}</div>` : inner
  const { NextRequest } = await import("next/server")
  const dispatchEmail = D.dispatchEmail as (p: Row) => Promise<Row>
  const send = (p: Row) => drive(() => dispatchEmail({ brokerageId: B, userId: U, humanApproved: true, subject: "December market report", html: "<p>Prices in your neighborhood rose 2% this month.</p>", ...p }))
  const post = (path: string, init: { json?: Row; form?: Record<string, string>; multipart?: Record<string, string> }) => {
    nextIp()
    const url = `https://app.vipagentos.com${path}`
    if (init.json) return new NextRequest(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(init.json) })
    if (init.multipart) { const fd = new FormData(); for (const [k, v] of Object.entries(init.multipart)) fd.append(k, v); return new NextRequest(url, { method: "POST", body: fd }) }
    return new NextRequest(url, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams(init.form ?? {}).toString() })
  }
  const callPost = async (req: any) => { const res = await quiet(() => ROUTE.POST(req)) as Response; return { status: res.status, body: await res.json().catch(() => null) as Row | null } }
  const rows = (mem: MemClient, t: string) => (mem.tables[t] ?? []) as Row[]

  // ══ FOOTER ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("FOOTER — every marketing email: sender, postal address, a no-login link and RFC 8058 one-click, or it does not go")
  {
    world()
    const nl = await send({ to: "subscriber-only@example.test", channelPurpose: "campaign", systemSource: "newsletter" })
    const wire = lastSent()
    const h = (wire?.headers ?? {}) as Record<string, string>
    check("FOOTER POSITIVE an ADDRESS-ONLY newsletter (no contact row) carries List-Unsubscribe <https…> + List-Unsubscribe-Post One-Click",
      nl.r?.success === true && sentCount() === 1 && /^<https:\/\/[^>]+\/api\/unsubscribe\?[^>]+>$/.test(h["List-Unsubscribe"] ?? "") && h["List-Unsubscribe-Post"] === "List-Unsubscribe=One-Click",
      { r: nl.r, threw: nl.threw, headers: h })
    check("FOOTER POSITIVE …and its body names the sender and the physical postal address, with a visible no-login unsubscribe / preferences link",
      /Harbor Realty/.test(String(wire?.html)) && /100 Harbor Blvd, Suite 2, Destin, FL 32541/.test(String(wire?.html)) && /href="https:\/\/[^"]+\/unsubscribe\?/.test(String(wire?.html)) && /Harbor Realty, 100 Harbor Blvd/.test(String(wire?.text)),
      String(wire?.html).slice(-900))

    world()
    const bare = await send({ brokerageId: B_BARE, to: "subscriber-only@example.test", channelPurpose: "campaign", systemSource: "newsletter" })
    check("FOOTER NEGATIVE a marketing email from a brokerage with NO postal address on file is REFUSED at the dispatcher — zero provider calls, the gap named in plain English",
      bare.r?.success === false && bare.r?.providerKey === "marketing_footer_gate" && sentCount() === 0 && /postal address/.test(String(bare.r?.error)) && !/[a-z]+_[a-z_]+/.test(String(bare.r?.error).replace(/marketing_footer_gate/, "")),
      { r: bare.r, threw: bare.threw, sent: sentCount() })

    world()
    delete process.env.SECRETS_ENCRYPTION_KEY
    const unsigned = await send({ to: "subscriber-only@example.test", channelPurpose: "campaign", systemSource: "newsletter" })
    process.env.SECRETS_ENCRYPTION_KEY = TEST_SIGNING_KEY
    check("FOOTER NEGATIVE with no signing key an address-only marketing send has no credential → REFUSED (fail closed), zero provider calls",
      unsigned.r?.success === false && unsigned.r?.providerKey === "marketing_footer_gate" && sentCount() === 0, { r: unsigned.r, threw: unsigned.threw })

    world()
    const unstated = await send({ to: "subscriber-only@example.test", systemSource: "newsletter" })
    check("FOOTER POSITIVE a newsletter with NO stated purpose is still marketing (it was `conversation` at base) → full footer + one-click",
      unstated.r?.success === true && (lastSent()?.headers as Row | undefined)?.["List-Unsubscribe-Post"] === "List-Unsubscribe=One-Click", { r: unstated.r, h: lastSent()?.headers })

    const noLogoWorld = world()
    ;(noLogoWorld.tables.brokerages as Row[]).find((b) => b.id === B)!.logo_url = null // FIXTURE MOVED control: the same world with no logo
    const noLogo = await send({ to: "subscriber-only@example.test", systemSource: "newsletter" })
    check("FOOTER NEGATIVE (OI-W160-13 control) the same newsletter with no logo on file is HELD at the footer gate, zero provider calls",
      noLogo.r?.success === false && noLogo.r?.providerKey === "marketing_footer_gate" && /your logo/.test(JSON.stringify(noLogo.r)) && sentCount() === 0, { r: noLogo.r, threw: noLogo.threw })

    world()
    const byToken = await send({ to: mail(C1), contactId: C1, channelPurpose: "campaign", systemSource: "email_campaign" })
    check("FOOTER POSITIVE a contact's marketing email carries THEIR token link (c + t) with one-click",
      byToken.r?.success === true && new RegExp(`/api/unsubscribe\\?c=${C1}&t=${TOK[C1]}&channel=email>$`).test(String((lastSent()?.headers as Row)?.["List-Unsubscribe"])), lastSent()?.headers)

    world()
    const lead = await send({ to: "lead-one@example.test", leadId: L1, channelPurpose: "campaign", systemSource: "ai_isa" })
    check("FOOTER POSITIVE a LEAD's marketing email carries a SIGNED credential (not the lead id) with one-click",
      lead.r?.success === true && /\/api\/unsubscribe\?s=[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+&channel=email>$/.test(String((lastSent()?.headers as Row)?.["List-Unsubscribe"])) && !String(lastSent()?.html).includes(L1),
      { r: lead.r, threw: lead.threw, h: lastSent()?.headers })

    world()
    const once = await send({ to: mail(C2), contactId: C2, channelPurpose: "conversation", systemSource: "inbox" })
    const firstHtml = String(lastSent()?.html ?? "")
    const twice = await send({ to: mail(C2), contactId: C2, channelPurpose: "conversation", systemSource: "inbox", html: firstHtml, subject: "Re: your question" })
    const second = String(lastSent()?.html ?? "")
    const n = (s: string, re: RegExp) => (s.match(re) ?? []).length
    check("FOOTER POSITIVE an already-assembled body (pre-assembled by a caller, then dispatched) carries ONE footer and ONE legal line, not two",
      once.r?.success === true && twice.r?.success === true && n(second, /Unsubscribe or manage your email preferences/g) === 1 && n(second, /Equal Housing Opportunity/g) === 1,
      { a: n(firstHtml, /Equal Housing Opportunity/g), b: n(second, /Equal Housing Opportunity/g) })
  }

  // ══ IDENTIFICATION (follow-up, lane 159L's finding) ═══════════════════════════════════════════════════════════════════════
  section("IDENTIFICATION — a marketing email says it is an ADVERTISEMENT unless a recorded consent excuses it, and carries the brokerage's License #")
  {
    const labelled = (w: Row | undefined) => />Advertisement<\/p>/.test(String(w?.html)) && /\nADVERTISEMENT\n/.test(String(w?.text))
    const unlabelled = (w: Row | undefined) => !!w && !/Advertisement/i.test(String(w.html)) && !/ADVERTISEMENT/.test(String(w.text))
    const consentRow = (cid: string, r: Row) => ({ id: id(), brokerage_id: B, contact_id: cid, consented: true, consent_source: "website_form", created_at: new Date(Date.now() - 86_400_000).toISOString(), ...r })
    const BROKERAGE_LINE = "FL License # CQ1001234", OFFICE_LINE = "FL License # CQ2005678"

    world()
    const noRecord = await send({ to: mail(C1), contactId: C1, channelPurpose: "campaign", systemSource: "email_campaign", subject: "Spring open houses" })
    const w1 = lastSent()
    const html1 = String(w1?.html ?? "")
    check("ADV POSITIVE a marketing email to a contact with NO recorded consent is identified as an Advertisement — bold, on its own line, opening the footer (html and text)",
      noRecord.r?.success === true && labelled(w1) && html1.indexOf(">Advertisement</p>") < html1.indexOf("Unsubscribe or manage your email preferences"),
      { r: noRecord.r, threw: noRecord.threw, tail: html1.slice(-1100) })
    const addr = await send({ to: "subscriber-only@example.test", channelPurpose: "campaign", systemSource: "newsletter", subject: "Gulf Coast market notes" })
    check("ADV POSITIVE an address-only newsletter (no consent record to read) is labelled too", addr.r?.success === true && labelled(lastSent()), { r: addr.r, threw: addr.threw })

    const mem = world()
    mem.tables.contact_consent_events.push(consentRow(C2, { consent_type: "email", channels: ["email"], purposes: ["real_estate_services"] }))
    const consented = await send({ to: mail(C2), contactId: C2, channelPurpose: "campaign", systemSource: "email_campaign", subject: "Spring open houses" })
    const w2 = lastSent()
    check("ADV NEGATIVE a contact whose RECORDED consent names email and covers the message is NOT labelled — and the rest of the footer (sender, postal address, License #, unsubscribe) still stands",
      consented.r?.success === true && unlabelled(w2) && String(w2?.html).includes("100 Harbor Blvd") && String(w2?.html).includes(BROKERAGE_LINE) && /Unsubscribe or manage/.test(String(w2?.html)),
      { r: consented.r, threw: consented.threw, tail: String(w2?.html ?? "").slice(-900) })
    mem.tables.contact_consent_events.push(consentRow(C3, { consent_type: "email", channels: null, purposes: null }))
    const legacy = await send({ to: mail(C3), contactId: C3, channelPurpose: "campaign", systemSource: "email_campaign", subject: "Spring open houses" })
    check("ADV NEGATIVE (fail closed) a LEGACY consent row (no channels, no purposes recorded) does not excuse the label", legacy.r?.success === true && labelled(lastSent()), { r: legacy.r, threw: legacy.threw })
    mem.tables.contact_consent_events.push(consentRow(C4, { consent_type: "email", channels: ["email"], purposes: ["home_valuation"] }))
    const narrow = await send({ to: mail(C4), contactId: C4, channelPurpose: "campaign", systemSource: "email_campaign", subject: "Spring open houses" })
    check("ADV NEGATIVE a NARROW consent (a home-value request) does not excuse the label on a general marketing email", narrow.r?.success === true && labelled(lastSent()), { r: narrow.r, threw: narrow.threw })
    mem.tables.contact_consent_events.push(consentRow(C5, { consent_type: "email", channels: ["email"], purposes: ["listing_alerts"] }))
    const alert = await send({ to: mail(C5), contactId: C5, campaignPurpose: "property_alert", systemSource: "property_alert", subject: "A new listing matches your search", html: "<p>12 Dune Ln just listed.</p>" })
    const alertOk = alert.r?.success === true && unlabelled(lastSent())
    const nl5 = await send({ to: mail(C5), contactId: C5, channelPurpose: "campaign", systemSource: "newsletter", subject: "Gulf Coast market notes" })
    check("ADV the consent's PURPOSE decides: a listing-alerts consent excuses the label on a property alert, and NOT on a newsletter to the same person",
      alertOk && nl5.r?.success === true && labelled(lastSent()), { alert: alert.r, alertThrew: alert.threw, nl: nl5.r })

    world({ refuse: { contact_consent_events: "permission denied for table contact_consent_events" } })
    const unread = await send({ to: mail(C2), contactId: C2, channelPurpose: "update", systemSource: "agent_client_message", subject: "Your quarterly home update" })
    check("ADV NEGATIVE (fail closed) a consent ledger that cannot be read never reads as consent — the email that goes out is labelled",
      unread.r?.success === true && labelled(lastSent()), { r: unread.r, threw: unread.threw })

    world()
    const tx = await send({ to: mail(C1), contactId: C1, channelPurpose: "transactional", systemSource: "transaction_parties_notice", subject: "Your closing moved", html: "<p>Your closing is now Friday.</p>" })
    const txWire = lastSent()
    const conv = await send({ to: mail(C2), contactId: C2, channelPurpose: "conversation", systemSource: "inbox", subject: "Re: your question" })
    const convWire = lastSent()
    check("ADV POSITIVE CONTROL a transactional notice and a one-to-one conversation carry NO advertisement label and no License line (identification is for marketing only)",
      tx.r?.success === true && conv.r?.success === true && unlabelled(txWire) && unlabelled(convWire) && !String(txWire?.html).includes("License #") && !String(convWire?.html).includes("License #"),
      { tx: tx.r, conv: conv.r })

    world()
    const brk = await send({ to: mail(C1), contactId: C1, channelPurpose: "campaign", systemSource: "email_campaign", subject: "Spring open houses" })
    const wb = lastSent()
    check("LICENSE POSITIVE a marketing email carries the brokerage of record's License # (html and text), spelled License",
      brk.r?.success === true && String(wb?.html).includes(BROKERAGE_LINE) && String(wb?.text).includes(BROKERAGE_LINE) && !/licence/i.test(`${wb?.html}${wb?.text}`),
      { r: brk.r, threw: brk.threw })
    const off = await send({ userId: U_OFFICE, to: mail(C2), contactId: C2, channelPurpose: "campaign", systemSource: "email_campaign", subject: "Navarre open houses" })
    const wo = String(lastSent()?.html ?? "")
    check("LICENSE POSITIVE the OFFICE tier: an agent in an office holding its own License # sends with the OFFICE's line — not the brokerage's, and not the agent's personal license",
      off.r?.success === true && wo.includes(OFFICE_LINE) && !wo.includes(BROKERAGE_LINE) && !wo.includes("SL7770001"), { r: off.r, threw: off.threw, tail: wo.slice(-700) })

    world()
    const nolic = await send({ brokerageId: B_NOLIC, to: "subscriber-only@example.test", channelPurpose: "campaign", systemSource: "newsletter", subject: "Navarre market notes" })
    check("LICENSE NEGATIVE a marketing email from a brokerage with NO License # on file (nor an office with one) is REFUSED at the dispatcher — zero provider calls, named in plain English",
      nolic.r?.success === false && nolic.r?.providerKey === "marketing_footer_gate" && sentCount() === 0 && /License #/.test(String(nolic.r?.error)) && !/[a-z]+_[a-z_]+/.test(String(nolic.r?.error).replace(/marketing_footer_gate/, "")),
      { r: nolic.r, threw: nolic.threw, sent: sentCount() })
    const nolicConv = await send({ brokerageId: B_NOLIC, to: "neighbor@example.test", channelPurpose: "conversation", systemSource: "inbox", subject: "Re: the HOA question" })
    check("LICENSE POSITIVE CONTROL the same brokerage's one-to-one conversation is sent (the License # rule binds marketing only)", nolicConv.r?.success === true && sentCount() === 1, { r: nolicConv.r, threw: nolicConv.threw })

    // Wiring, on stripped source: ONE consent reader and ONE brand cascade — no second reading of either store.
    const ae = blankStrings(stripComments(raw("lib/kernel/communications/assemble-email.ts")))
    const aeCalls = stripComments(raw("lib/kernel/communications/assemble-email.ts"))
    const secondRead = (src: string) => /\.from\(\s*['"]contact_consent_events['"]|license_number/.test(src)
    check("WIRING the label reads the ONE consent scope reader (consentScopeFor + answerConsentQuestion) and the License line the ONE brand cascade (resolveBrandContext) — neither store is read a second way",
      /\bconsentScopeFor\(/.test(ae) && /\banswerConsentQuestion\(/.test(ae) && /\bresolveBrandContext\(/.test(ae) && !secondRead(aeCalls))
    check("WIRING POSITIVE CONTROL the second-read finder sees a planted ledger read and a planted License column",
      secondRead(`await s.from('contact_consent_events').select('*')`) && secondRead(`.select('license_number, license_state')`) && !secondRead("resolveBrandContext({ brokerageId })"))
  }

  // ══ CAMPAIGN AGENT ═════════════════════════════════════════════════════════════════════════════════════════════════════════
  // lib/marketing/email-campaign-sender.ts read the campaign's agent (email_campaigns.agent_id → agents.id) as a users.id: the
  // From lookup never matched, and every send named an agents.id as the dispatcher's acting user. Driven through the REAL sender
  // and the REAL dispatcher; what went on the wire, the footer's License line (it follows the acting user's office) and the
  // action ledger's actor are the evidence. The tenant HAS a verified sender here, so a wrong crossing still sends — from the
  // wrong address, as the wrong person — which is exactly what the checks below must see.
  section("CAMPAIGN AGENT — the campaign sender crosses agents.id to the PERSON through agents.user_id, inside the campaign's tenant")
  {
    const SENDER = await load("lib/marketing/email-campaign-sender.ts")
    const sendCampaignNow = SENDER.sendCampaignNow as undefined | ((svc: MemClient, campaignId: string) => Promise<Row>)
    const OFFICE_LINE = "FL License # CQ2005678"
    const campaignWorld = (agentId: string | null) => {
      const mem = world()
      const CMP = id()
      const T = mem.tables as Record<string, Row[]>
      ;(T.platform_credentials ??= []).push({ id: id(), brokerage_id: B, platform: "sendgrid", is_active: true, config: { from_email: TENANT_SENDER, from_name: "Harbor Realty" } })
      ;(T.email_campaigns ??= []).push({ id: CMP, brokerage_id: B, agent_id: agentId, created_by: U, subject_line: "Navarre spring market", content: "<p>Inventory in Navarre rose this month.</p>", template_id: null, status: "draft", audience_segment_id: null })
      ;(T.email_sends ??= []).push({ id: id(), campaign_id: CMP, contact_id: C1, status: "queued" })
      // FIXTURE MOVED (wave 160 lane LV-COMMS G10): an agent's campaign now reaches only that agent's own contacts, so the queued
      // recipient is the campaign agent's.
      for (const c of (T.contacts ?? []) as Row[]) if (c.id === C1 && agentId) c.agent_id = agentId
      // ...and the agent's seat is on the tenant's roster, as every live agent's is.
      for (const u of (T.users ?? []) as Row[]) if (u.id === U_OFFICE) Object.assign(u, { brokerage_id: B, user_type: "agent", status: "active", deleted_at: null })
      return { mem, CMP, T }
    }
    const run = (mem: MemClient, cmp: string) => sendCampaignNow ? drive(() => sendCampaignNow(mem, cmp)) : Promise.resolve({ r: undefined as Row | undefined, threw: "sendCampaignNow absent" })
    const actorOf = (T: Record<string, Row[]>) => (T.agent_action_ledger ?? []).filter((r) => r.action === "comms.email.send").map((r) => r.actor_user_id)

    const own = campaignWorld(AG_OFFICE)
    const ownRun = await run(own.mem, own.CMP)
    const ownWire = lastSent()
    check("CAMPAIGN AGENT POSITIVE the campaign's own agent sends as that agent's PERSON: From is the agent user's address (not the tenant fallback), the dispatcher acts as the users.id (ledger actor), and the office tier's License # follows that person",
      ownRun.r?.ok === true && ownRun.r?.sent === 1 && sentCount() === 1 && String(ownWire?.from ?? "").includes(AGENT_MAIL) && !String(ownWire?.from ?? "").includes(TENANT_SENDER)
        && String(ownWire?.html).includes(OFFICE_LINE) && actorOf(own.T).length === 1 && actorOf(own.T).every((a) => a === U_OFFICE),
      { r: ownRun.r, threw: ownRun.threw, from: ownWire?.from, actors: actorOf(own.T), agentsId: AG_OFFICE, tail: String(ownWire?.html ?? "").slice(-400) })

    const foreign = campaignWorld(AG_X)
    const foreignRun = await run(foreign.mem, foreign.CMP)
    const foreignStatus = foreign.T.email_campaigns?.[0]?.status
    check("CAMPAIGN AGENT NEGATIVE a campaign naming ANOTHER brokerage's agent is REFUSED before the claim — zero provider calls, never that person's address, the campaign left as it was, the reason in plain English",
      foreignRun.r?.ok === false && sentCount() === 0 && foreignStatus === "draft" && /roster/i.test(String(foreignRun.r?.error))
        && !/[a-z]+_[a-z_]+/.test(String(foreignRun.r?.error)) && !(G.__E2.sent as Row[]).some((w) => String(w.from ?? "").includes(OTHER_AGENT_MAIL)),
      { r: foreignRun.r, threw: foreignRun.threw, sent: sentCount(), status: foreignStatus })

    const none = campaignWorld(null)
    const noneRun = await run(none.mem, none.CMP)
    check("CAMPAIGN AGENT POSITIVE CONTROL a campaign with NO agent still goes out, from the brokerage's verified sender, acting as nobody in particular (the refusal above is not a blanket refusal)",
      noneRun.r?.ok === true && sentCount() === 1 && String(lastSent()?.from ?? "").includes(TENANT_SENDER) && actorOf(none.T).every((a) => !a),
      { r: noneRun.r, threw: noneRun.threw, from: lastSent()?.from, actors: actorOf(none.T) })

    // Wiring, on stripped source: no users row is keyed by the agents id, and no users-id slot is handed the agents id.
    const crossesWrong = (src: string) => /from\(\s*["']users["']\s*\)[^;]*\.eq\(\s*["']id["']\s*,\s*campaign\.agent_id\b/.test(src) || /\b(?:agentUserId|userId)\s*:\s*campaign\.agent_id\b/.test(src)
    check("CAMPAIGN AGENT WIRING the sender never reads users by the agents id, nor passes the agents id where a users id belongs (stripped source)",
      !!sendCampaignNow && !crossesWrong(stripComments(raw("lib/marketing/email-campaign-sender.ts"))))
    check("CAMPAIGN AGENT WIRING POSITIVE CONTROL the finder sees each planted wrong crossing, and passes the agents-to-agents subscriber filter",
      crossesWrong(`svc.from("users").select("email").eq("id", campaign.agent_id)`) && crossesWrong("userId: campaign.agent_id ?? undefined") && crossesWrong("{ agentUserId: campaign.agent_id }")
        && !crossesWrong(`subscriberQuery.eq("agent_id", campaign.agent_id)`))
  }

  // ══ CLASSIFICATION ═════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("CLASSIFICATION — by PRIMARY purpose (CAN-SPAM 16 CFR 316.3)")
  {
    const classify = CP.classifyEmailPrimaryPurpose as undefined | ((p: Row) => Row)
    const c = (p: Row) => (classify ? classify(p) : null)
    check("a drip / workflow sequence step (systemSource \"sequence\", no stated purpose) is MARKETING", c({ systemSource: "sequence", inferred: "conversation" })?.commercial === true)
    check("review request, property alert, lifetime touchpoint (typed campaign purposes) are MARKETING",
      ["review_request", "property_alert", "lifetime_touchpoint"].every((p) => c({ campaignPurpose: p, inferred: "campaign" })?.commercial === true))
    check("a registered transactional notice is TRANSACTIONAL with its statutory basis", c({ channelPurpose: "transactional", systemSource: "transaction_parties_notice", inferred: "transactional" })?.transactionalBasis === "complete_agreed_transaction")
    check("a transactional notice carrying a PROMOTIONAL block is MARKETING (primary purpose), never the reverse",
      c({ channelPurpose: "transactional", systemSource: "transaction_parties_notice", inferred: "transactional", html: `<p>Closing moved to Friday.</p>${promoBlock("<p>Thinking of selling?</p>")}` })?.commercial === true)
    check("an UNREGISTERED transactional claim is not verified (no basis) — the marketing opt-out still binds it",
      c({ channelPurpose: "transactional", systemSource: "queue_drain", inferred: "transactional" })?.transactionalBasis === null && c({ channelPurpose: "transactional", systemSource: "queue_drain", inferred: "transactional" })?.commercial === false)
    check("POSITIVE CONTROL a one-to-one conversation stays a conversation (the classifier does not call everything marketing)", c({ channelPurpose: "conversation", systemSource: "inbox", inferred: "conversation" })?.commercial === false)
    const reg = (CP.TRANSACTIONAL_EMAIL_SOURCES ?? {}) as Record<string, string>
    const bases = new Set((CP.TRANSACTIONAL_BASES ?? []) as string[])
    check("every registered transactional source names one of the five statutory bases (no free-text basis)", Object.keys(reg).length > 0 && Object.values(reg).every((b) => bases.has(b)), reg)
    const overlap = Object.keys(reg).filter((s) => (CP.COMMERCIAL_EMAIL_SOURCES as Set<string> | undefined)?.has(s))
    check("no source is BOTH a commercial and a transactional source (one vocabulary per function)", !!CP.COMMERCIAL_EMAIL_SOURCES && overlap.length === 0, overlap)
  }

  // ══ T49 ════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("T49 — an opt-out binds EVERY marketing variant, at once (T0 → T0+1)")
  {
    const mem = world()
    const opt = await callPost(post(`/api/unsubscribe`, { json: { token: TOK[C1], c: C1, channel: "email" } }))
    check("T49 POSITIVE the contact opts out through the footer link's page (token credential, no login) → 200", opt.status === 200 && opt.body?.success === true, opt)
    const variants: Array<[string, Row]> = [
      ["newsletter by contact", { channelPurpose: "campaign", systemSource: "newsletter" }],
      ["drip / sequence step", { systemSource: "sequence" }],
      ["bulk email campaign", { channelPurpose: "campaign", systemSource: "email_campaign" }],
      ["review request", { channelPurpose: "campaign", campaignPurpose: "review_request", systemSource: "review_automation" }],
      ["property alert", { channelPurpose: "campaign", campaignPurpose: "property_alert", systemSource: "property_alert" }],
      ["lifetime touchpoint", { channelPurpose: "campaign", campaignPurpose: "lifetime_touchpoint", systemSource: "lifetime_touchpoints" }],
      ["pre-listing drip (update)", { channelPurpose: "update", systemSource: "prelisting_drip" }],
    ]
    const refused: string[] = [], leaked: string[] = []
    for (const [label, v] of variants) {
      const before = sentCount()
      const r = await send({ to: mail(C1), contactId: C1, ...v, subject: `About your home: ${label}` })
      if (r.r?.success === false && sentCount() === before) refused.push(label); else leaked.push(label)
    }
    check(`T49 NEGATIVE every marketing variant to the opted-out contact is refused with zero provider calls (${variants.length} variants)`, leaked.length === 0, { leaked })
    const before = sentCount()
    const byAddr = await send({ to: mail(C1).toUpperCase(), channelPurpose: "campaign", systemSource: "newsletter" })
    check("T49 NEGATIVE …including an ADDRESS-ONLY newsletter to the same person's address (another spelling)", byAddr.r?.success === false && sentCount() === before, byAddr.r)
    const okBefore = sentCount()
    // Each variant with its own subject — identical content to one person on one day is ONE send by design (T53).
    for (const [label, v] of variants) await send({ to: mail(C2), contactId: C2, ...v, subject: `About your home: ${label}` })
    check("T49 POSITIVE CONTROL the same variants to a contact who did NOT opt out are all sent", sentCount() - okBefore === variants.length, { sent: sentCount() - okBefore })
    const sup = rows(mem, "contact_suppression_list").filter((r) => r.contact_id === C1 && r.channel === "email")
    const ev = rows(mem, "contact_consent_events").filter((r) => r.contact_id === C1)
    check("T49 the opt-out's PROVENANCE survives: the list row (source email_footer, reason) and the consent ledger row (consented false, its source)",
      sup.length === 1 && sup[0].source === "email_footer" && !!sup[0].suppression_reason && ev.some((e) => e.consented === false && e.consent_source === "email_footer" && e.consent_type === "email_unsubscribe"), { sup, ev })

    // The preference page's extra choices: texts and postal mail, by the person's choice.
    const pref = await callPost(post(`/api/unsubscribe`, { json: { token: TOK[C3], c: C3, channel: "email", channels: ["email", "sms", "mail"] } }))
    const smsAfter = await quiet(() => S.checkSuppression({ brokerageId: B, contactId: C3, channel: "sms" }, { client: mem }))
    const mailAfter = await quiet(() => S.checkSuppression({ brokerageId: B, contactId: C3, channel: "mail" }, { client: mem }))
    const c3rows = rows(mem, "contact_suppression_list").filter((r) => r.contact_id === C3)
    check("T49 POSITIVE the preference page's \"also stop texts / postal mail\" choices bind those channels too, each with its own provenance",
      pref.status === 200 && smsAfter?.suppressed === true && mailAfter?.suppressed === true && c3rows.some((r) => r.channel === "sms" && r.source === "email_preference_center"), { pref, smsAfter, mailAfter, c3rows })
    const smsOther = await quiet(() => S.checkSuppression({ brokerageId: B, contactId: C1, channel: "sms" }, { client: mem }))
    check("T49 POSITIVE CONTROL an email-only opt-out does not silently stop texts the person did not ask to stop", smsOther?.suppressed === false, smsOther)

    // A LEAD opts out through its signed link (one-click), and the next campaign to that lead is refused.
    world()
    await send({ to: "lead-one@example.test", leadId: L1, channelPurpose: "campaign", systemSource: "ai_isa" })
    const leadHeader = String((lastSent()?.headers as Row | undefined)?.["List-Unsubscribe"] ?? "").replace(/^<|>$/g, "")
    const leadUrl = leadHeader ? new URL(leadHeader) : null
    const lone = leadUrl ? await callPost(post(`/api/unsubscribe${leadUrl.search}`, { form: { "List-Unsubscribe": "One-Click" } })) : null
    const lb = sentCount()
    const leadAfter = await send({ to: "lead-one@example.test", leadId: L1, channelPurpose: "campaign", systemSource: "ai_isa", subject: "New listings this week" })
    check("T49 NEGATIVE a LEAD's one-click opt-out (from the header the email carried) binds the next marketing email to them",
      lone?.status === 200 && leadAfter.r?.success === false && sentCount() === lb, { lone, leadAfter: leadAfter.r })
  }

  // ══ T50 ════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("T50 — transactional mail is classified, and a marketing opt-out never suppresses it")
  {
    const mem = world()
    await callPost(post(`/api/unsubscribe`, { json: { token: TOK[C1], c: C1, channel: "email" } }))
    const before = sentCount()
    const tx = await send({ to: mail(C1), contactId: C1, channelPurpose: "transactional", systemSource: "transaction_parties_notice", subject: "Your closing moved to Friday", html: "<p>Your closing is now Friday at 10am.</p>" })
    const wire = lastSent()
    check("T50 POSITIVE a VERIFIED transactional notice to a contact who unsubscribed from marketing IS SENT (one provider call)",
      tx.r?.success === true && sentCount() === before + 1, { r: tx.r, threw: tx.threw })
    check("T50 POSITIVE …and it carries no marketing footer or List-Unsubscribe (a transactional message is not marketing)",
      !!wire && Object.keys((wire.headers ?? {}) as Row).length === 0 && !/Unsubscribe or manage/.test(String(wire.html)), wire?.headers)
    const promoBefore = sentCount()
    const promo = await send({ to: mail(C1), contactId: C1, channelPurpose: "transactional", systemSource: "transaction_parties_notice", subject: "Your closing moved to Friday",
      html: `<p>Your closing is now Friday at 10am.</p>${promoBlock("<p>Know someone selling? Ask about our listing special.</p>")}` })
    check("T50 NEGATIVE the same notice WITH a promotional block is marketing by primary purpose → the opt-out binds, zero provider calls",
      promo.r?.success === false && sentCount() === promoBefore, promo.r)
    const unregBefore = sentCount()
    const unreg = await send({ to: mail(C1), contactId: C1, channelPurpose: "transactional", systemSource: "queue_drain", subject: "Update" })
    check("T50 NEGATIVE a 'transactional' claim from a sender NOT registered as one is not exempt — the opt-out binds", unreg.r?.success === false && sentCount() === unregBefore, unreg.r)
    mem.tables.contact_suppression_list.push({ id: id(), brokerage_id: B, contact_id: C4, email: mail(C4), channel: "email", suppression_reason: "Hard bounce", source: "manual", created_at: new Date().toISOString() })
    const bounceBefore = sentCount()
    const bounced = await send({ to: mail(C4), contactId: C4, channelPurpose: "transactional", systemSource: "transaction_parties_notice", subject: "Your closing moved" })
    check("T50 NEGATIVE only MARKETING opt-outs are passed over: a non-unsubscribe row (an admin / bounce block) still stops a transactional email",
      bounced.r?.success === false && sentCount() === bounceBefore, bounced.r)
    mem.tables.contact_suppression_list.push({ id: id(), brokerage_id: B, contact_id: C3, email: mail(C3), channel: "email", suppression_reason: "Replied: please stop emailing me", source: "inbound_email", created_at: new Date().toISOString() })
    const replyBefore = sentCount()
    const replied = await send({ to: mail(C3), contactId: C3, channelPurpose: "transactional", systemSource: "transaction_parties_notice", subject: "Your closing moved" })
    check("T50 NEGATIVE an AMBIGUOUS stop (an emailed reply — it may have answered anything) still stops a transactional email (fail closed)",
      replied.r?.success === false && sentCount() === replyBefore, replied.r)
    G.__E2.mem.tables.platform_suppression_list.push({ id: id(), email: mail(C5), reason: "spam_complaint" })
    const platBefore = sentCount()
    const plat = await send({ to: mail(C5), contactId: C5, channelPurpose: "transactional", systemSource: "transaction_parties_notice", subject: "Your closing moved" })
    check("T50 NEGATIVE the platform suppression list (a spam complaint) still binds a transactional email", plat.r?.success === false && sentCount() === platBefore, plat.r)
    const ok = await send({ to: mail(C2), contactId: C2, channelPurpose: "transactional", systemSource: "transaction_parties_notice", subject: "Your closing moved" })
    check("T50 POSITIVE CONTROL a transactional notice to a contact with no opt-out is sent", ok.r?.success === true, ok.r)
  }

  // ══ T51 ════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("T51 — the marketing unsubscribe needs no login")
  {
    const auth = await load("app/constants/auth.ts")
    const cls = (p: string) => (typeof auth.classifyProxyPath === "function" ? auth.classifyProxyPath(p) : "unknown")
    check("T51 POSITIVE the proxy lets an anonymous person reach the page and the endpoint (/unsubscribe, /api/unsubscribe are not protected)",
      ["/unsubscribe", "/api/unsubscribe"].every((p) => cls(p) === "open" || cls(p) === "public"), { page: cls("/unsubscribe"), api: cls("/api/unsubscribe") })
    check("T51 POSITIVE CONTROL the classifier does protect a signed-in surface", cls("/dashboard") === "protected", cls("/dashboard"))

    const mem = world()
    G.__E2.sessionAsked = 0
    const writesBefore = mem.writes.length
    nextIp()
    const getRes = typeof ROUTE.GET === "function" ? await quiet(() => ROUTE.GET(new NextRequest(`https://app.vipagentos.com/api/unsubscribe?c=${C1}&t=${TOK[C1]}&channel=email`))) as Response : null
    check("T51 NEGATIVE a GET (a link scanner, a preview pane) writes NOTHING and sends the person to the confirmation page with the same credential",
      !!getRes && getRes.status === 303 && /\/unsubscribe\?c=/.test(getRes.headers.get("location") ?? "") && mem.writes.length === writesBefore,
      { status: getRes?.status, loc: getRes?.headers.get("location"), writes: mem.writes.length - writesBefore })
    const one = await callPost(post(`/api/unsubscribe?c=${C1}&t=${TOK[C1]}&channel=email`, { form: { "List-Unsubscribe": "One-Click" } }))
    const oneRows = rows(mem, "contact_suppression_list").filter((r) => r.contact_id === C1)
    check("T51 POSITIVE the RFC 8058 one-click POST (form body, credential in the query, no cookie, no session) unsubscribes — source email_one_click",
      one.status === 200 && oneRows.length === 1 && oneRows[0].source === "email_one_click" && G.__E2.sessionAsked === 0, { one, oneRows, sessionAsked: G.__E2.sessionAsked })
    const multi = await callPost(post(`/api/unsubscribe?c=${C2}&t=${TOK[C2]}&channel=email`, { multipart: { "List-Unsubscribe": "One-Click" } }))
    check("T51 POSITIVE …and the multipart/form-data body RFC 8058 says a receiver SHOULD send", multi.status === 200 && rows(mem, "contact_suppression_list").some((r) => r.contact_id === C2 && r.source === "email_one_click"), multi)
    const rowsBefore = rows(mem, "contact_suppression_list").length
    const again = await callPost(post(`/api/unsubscribe?c=${C1}&t=${TOK[C1]}&channel=email`, { form: { "List-Unsubscribe": "One-Click" } }))
    const again2 = await callPost(post(`/api/unsubscribe`, { json: { token: TOK[C1], c: C1, channel: "email" } }))
    check("T51 IDEMPOTENT a second one-click and a later page click succeed and write NO new row", again.status === 200 && again2.status === 200 && rows(mem, "contact_suppression_list").length === rowsBefore,
      { again, again2, added: rows(mem, "contact_suppression_list").length - rowsBefore })
    const w2 = mem.writes.length
    const forged = await callPost(post(`/api/unsubscribe?c=${C3}&t=${id()}&channel=email`, { form: { "List-Unsubscribe": "One-Click" } }))
    const unknownLegacy = await callPost(post(`/api/unsubscribe`, { json: { contactId: id(), channel: "email" } }))
    const forgedSigned = await callPost(post(`/api/unsubscribe?s=eyJ2IjoxfQ.AAAAAAAAAAAAAAAAAAAAAA&channel=email`, { form: { "List-Unsubscribe": "One-Click" } }))
    check("T51 NEGATIVE a forged token, a forged signed link and an unknown id are each refused with NO write",
      forged.status === 404 && forgedSigned.status === 404 && unknownLegacy.status === 404 && mem.writes.length === w2, { forged, forgedSigned, unknownLegacy, writes: mem.writes.length - w2 })
    check("T51 NEGATIVE …with ONE identical answer, so the route never says whether an id is a person (base said \"Contact not found\")",
      JSON.stringify(forged.body) === JSON.stringify(unknownLegacy.body) && JSON.stringify(forged.body) === JSON.stringify(forgedSigned.body), { forged: forged.body, unknown: unknownLegacy.body, signed: forgedSigned.body })

    // End to end: the link the email ACTUALLY carried works, and the next newsletter to that address is refused.
    world()
    await send({ to: "reader@example.test", channelPurpose: "campaign", systemSource: "newsletter" })
    const hdr = String((lastSent()?.headers as Row | undefined)?.["List-Unsubscribe"] ?? "").replace(/^<|>$/g, "")
    const u = hdr ? new URL(hdr) : null
    const e2e = u ? await callPost(post(`/api/unsubscribe${u.search}`, { form: { "List-Unsubscribe": "One-Click" } })) : null
    const after = sentCount()
    const next = await send({ to: "reader@example.test", channelPurpose: "campaign", systemSource: "newsletter", subject: "January market report" })
    check("T51 END TO END the one-click link an address-only newsletter carried unsubscribes that address, and the next issue is refused (zero provider calls)",
      e2e?.status === 200 && next.r?.success === false && sentCount() === after, { e2e, next: next.r })
  }

  // ══ T53 ════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("T53 — a duplicate marketing send is reconciled by its idempotency key")
  {
    const mem = world()
    const a = await send({ to: "dup@example.test", channelPurpose: "campaign", systemSource: "newsletter" })
    const b = await send({ to: "dup@example.test", channelPurpose: "campaign", systemSource: "newsletter" })
    const sendRows = rows(mem, "agent_action_ledger").filter((r) => r.action === "comms.email.send")
    check("T53 NEGATIVE the same newsletter to the same person twice (no caller key, no cycle) reaches the provider ONCE",
      a.r?.success === true && sentCount() === 1, { a: a.r, b: b.r, sent: sentCount() })
    check("T53 POSITIVE …the duplicate is RECONCILED, not failed: it returns the first send's result (success, same message id)",
      b.r?.success === true && b.r?.messageId === a.r?.messageId && !!a.r?.messageId, { a: a.r, b: b.r })
    check("T53 the ledger holds ONE claim, keyed by content (key_source content)",
      sendRows.length === 1 && sendRows[0].detail?.send_intent?.key_source === "content", sendRows.map((r) => ({ key: r.idempotency_key, src: r.detail?.send_intent?.key_source })))
    await send({ to: "dup@example.test", channelPurpose: "campaign", systemSource: "newsletter", subject: "A different issue" })
    check("T53 POSITIVE CONTROL a DIFFERENT message to the same person is a new key and is sent", sentCount() === 2, { sent: sentCount() })
    world()
    await send({ to: mail(C2), contactId: C2, channelPurpose: "conversation", systemSource: "inbox", subject: "Quick question" })
    await send({ to: mail(C2), contactId: C2, channelPurpose: "conversation", systemSource: "inbox", subject: "Quick question" })
    check("T53 POSITIVE CONTROL a one-to-one conversation is NOT content-deduplicated (a person may say the same thing twice)", sentCount() === 2, { sent: sentCount() })
  }

  // ══ T56 ════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("T56 — review requests are neutral (no sentiment gating)")
  {
    const P = await load("lib/reputation/review-ask-policy.ts")
    const screen = P.screenReviewAskCopy as undefined | ((p: Row) => Array<{ code: string }>)
    const gated = screen?.({ subject: "Quick favor", body: "If you were happy with our service, please leave us a review on Google." }) ?? []
    const routed = screen?.({ body: "If you had any problems, contact us first before posting a review." }) ?? []
    check("T56 NEGATIVE the copy screen refuses a sentiment-gated ask (\"if you were happy … leave a review\") and a route-unhappy-clients-first ask",
      gated.some((v) => v.code === "gating") && routed.some((v) => v.code === "gating"), { gated, routed })
    const manual = P.composeManualReviewAsk?.({ firstName: "Pat", address: "12 Gulf Dr", url: "https://g.page/r/example" })
    check("T56 POSITIVE CONTROL the neutral ask the product sends passes the same screen (no false positive)", !!manual && (screen?.(manual) ?? ["x"]).length === 0, manual)
    const choose = P.chooseReviewChannel as undefined | ((c: Row) => string | null)
    const happy = choose?.({ email: "a@example.test", sentiment: "positive", nps_score: 10 })
    const unhappy = choose?.({ email: "a@example.test", sentiment: "negative", nps_score: 1 })
    check("T56 the channel choice is the same for a happy and an unhappy client (sentiment is not an input)", !!happy && happy === unhappy, { happy, unhappy })
    const engine = blankStrings(stripComments(raw("lib/reputation/review-ask.ts")))
    const SENTIMENT_READ = /\.\s*(sentiment\w*|nps\w*|satisfaction\w*|csat\w*|star_rating|rating_given)\b/
    check("T56 the review engine reads no sentiment / NPS / satisfaction field before asking (stripped source)", engine.length > 0 && !SENTIMENT_READ.test(engine))
    check("T56 POSITIVE CONTROL the finder sees a planted sentiment gate", SENTIMENT_READ.test(blankStrings(stripComments("if (contact.sentiment === 'positive') await ask()"))))
    check("T56 a review request is a MARKETING email: it carries the full footer and honours the opt-out (T49 drove it)",
      CP.classifyEmailPrimaryPurpose?.({ campaignPurpose: "review_request", inferred: "campaign" })?.commercial === true)
  }

  // ══ OWNER RULINGS (resume 2026-12-07) ═══════════════════════════════════════════════════════════════════════════════════════
  // G159-14 (e-mail part), OC-21 (the platform's own marketing is a separate publisher) and OC-13 (the correct OFFICE). Driven through
  // the REAL dispatcher, the REAL unsubscribe route and the REAL platform follow-up ladder. The delivery brokerage for platform mail is
  // B — "Harbor Realty", with a brand signature on file — so any tenant identity leaking onto the platform's email is visible.
  section("PUBLISHER — the platform's own email is the platform's (OC-21); an opt-out binds whoever publishes; the correct office's imprint")
  {
    const PROSPECT = "riley.owner@prospect-realty.test", PROSPECT2 = "sam.broker@other-prospect.test"
    const platformWorld = (brandKit: Row = { name: "VIP Agents", legalName: PLATFORM_LEGAL, postalAddress: PLATFORM_POSTAL }) => {
      const mem = world()
      const T = mem.tables as Record<string, Row[]>
      // FIXTURE MOVED (legal r4 P1): a case's legal name goes on the legal record; the brand kit keeps the rest.
      const { legalName: recordName, ...kit } = brandKit
      T.platform_settings = [{ id: id(), product_brand: kit, legal_record: recordName ? { legalEntityName: recordName } : null }]
      T.brokerage_brand_settings = [{ id: id(), brokerage_id: B, email_signature_html: `<p>${TENANT_BRAND_SIGNATURE}</p>` }]
      const twoHoursAgo = new Date(Date.now() - 2 * 3_600_000).toISOString()
      T.platform_prospects = [
        { id: id(), email: PROSPECT, name: "Riley", company: "Prospect Realty", role_interest: "broker_owner", source: "site_form", status: "new", followup_count: 0, last_followup_at: null, details: {}, created_at: twoHoursAgo },
        { id: id(), email: PROSPECT2, name: "Sam", company: "Other Prospect", role_interest: "team_lead", source: "site_form", status: "new", followup_count: 0, last_followup_at: null, details: {}, created_at: twoHoursAgo },
      ]
      return { mem, T }
    }
    const tenantLeak = (w: Row | undefined) => /Harbor Realty|100 Harbor Blvd|License #|Equal Housing/.test(`${w?.html ?? ""}\n${w?.text ?? ""}`)
    const decodeSigned = (w: Row | undefined): Row | null => {
      const hdr = String((w?.headers as Row | undefined)?.["List-Unsubscribe"] ?? "").replace(/^<|>$/g, "")
      const s = hdr ? new URL(hdr).searchParams.get("s") : null
      try { return s ? JSON.parse(Buffer.from(s.slice(0, s.lastIndexOf(".")), "base64url").toString("utf8")) as Row : null } catch { return null }
    }
    const platformSend = (p: Row) => send({ userId: U_STAFF, subject: "Run your brokerage with an AI team", html: "<p>Here is what the platform would do for Prospect Realty.</p>", ...p })

    // ── the platform's marketing email: the platform's identity, never the delivery brokerage's ──
    platformWorld()
    const pm = await platformSend({ to: PROSPECT, systemSource: "platform_prospect_intro" })
    const pw = lastSent()
    const claim = decodeSigned(pw)
    check("OC-21 POSITIVE a platform MARKETING email (platform staff, the platform's own source) carries the PLATFORM's legal name and postal address, is labelled an Advertisement, and has a one-click opt-out of the platform's own kind",
      pm.r?.success === true && sentCount() === 1 && String(pw?.html).includes(`${PLATFORM_LEGAL}, ${PLATFORM_POSTAL}`) && String(pw?.text).includes(`${PLATFORM_LEGAL}, ${PLATFORM_POSTAL}`)
        && />Advertisement<\/p>/.test(String(pw?.html)) && (pw?.headers as Row | undefined)?.["List-Unsubscribe-Post"] === "List-Unsubscribe=One-Click" && claim?.k === "p" && claim?.b === "platform",
      { r: pm.r, threw: pm.threw, claim, tail: String(pw?.html ?? "").slice(-900) })
    check("OC-21 NEGATIVE …and NOTHING of the delivery brokerage rides it: no tenant name, postal address, signature (the staffer's or the brokerage's), License # or real-estate disclosure",
      !!pw && !tenantLeak(pw) && !String(pw?.html).includes(STAFF_SIGNATURE) && !String(pw?.html).includes(TENANT_BRAND_SIGNATURE), String(pw?.html ?? "").slice(-1200))

    platformWorld()
    const pt = await platformSend({ to: PROSPECT, channelPurpose: "transactional", systemSource: "platform_prospect_signup_link", subject: "Your VIP Agents signup link", html: "<p>Here's the link to start your free trial: https://vipagents.ai/get-started</p>" })
    const ptw = lastSent()
    check("TRANSACTIONAL POSITIVE the platform's transactional email (the signup link the person asked for) is sent with NO Advertisement label, no marketing footer and no List-Unsubscribe — and no tenant identity",
      pt.r?.success === true && !!ptw && !/Advertisement/i.test(`${ptw.html}${ptw.text}`) && !/Unsubscribe or manage/.test(String(ptw.html)) && Object.keys((ptw.headers ?? {}) as Row).length === 0 && !tenantLeak(ptw) && !String(ptw.html).includes(TENANT_BRAND_SIGNATURE),
      { r: pt.r, threw: pt.threw, html: String(ptw?.html ?? "").slice(-700) })

    platformWorld({ name: "VIP Agents", legalName: PLATFORM_LEGAL })
    const noAddr = await platformSend({ to: PROSPECT, systemSource: "platform_prospect_intro" })
    check("OC-21 NEGATIVE a platform marketing email with NO platform postal address in the brand kit is REFUSED at the dispatcher (zero provider calls) — it never falls back to the delivery brokerage's address",
      noAddr.r?.success === false && noAddr.r?.providerKey === "marketing_footer_gate" && sentCount() === 0 && /platform's physical postal address/.test(String(noAddr.r?.error)) && !/[a-z]+_[a-z_]+/.test(String(noAddr.r?.error)),
      { r: noAddr.r, threw: noAddr.threw })

    platformWorld()
    const asTenant = await send({ userId: U, to: PROSPECT, systemSource: "platform_prospect_intro" })
    check("OC-21 NEGATIVE a TENANT user cannot publish as the platform: refused before assembly, zero provider calls, said in plain English",
      asTenant.r?.success === false && asTenant.r?.providerKey === "platform_publisher_gate" && sentCount() === 0 && /platform's own staff/.test(String(asTenant.r?.error)), { r: asTenant.r, threw: asTenant.threw })
    const toContact = await platformSend({ to: mail(C2), contactId: C2, channelPurpose: "transactional", systemSource: "platform_prospect_signup_link" })
    check("OC-21 NEGATIVE the platform's email cannot be aimed at a brokerage's CONTACT (the platform never reads a tenant's people)",
      toContact.r?.success === false && toContact.r?.providerKey === "platform_publisher_gate" && sentCount() === 0, { r: toContact.r, threw: toContact.threw })
    world({ refuse: { users: "permission denied for table users" } })
    const unreadRole = await platformSend({ to: PROSPECT, systemSource: "platform_prospect_intro" })
    check("OC-21 NEGATIVE (fail closed) when the sender's staff role cannot be read, the platform's email is refused — never assumed",
      unreadRole.r?.success === false && sentCount() === 0, { r: unreadRole.r, threw: unreadRole.threw })

    // ── the platform's opt-out: end to end from the header the email carried; bound whoever publishes ──
    const { mem: pmem, T: PT } = platformWorld()
    await platformSend({ to: PROSPECT, systemSource: "platform_prospect_intro" })
    const hdr = String((lastSent()?.headers as Row | undefined)?.["List-Unsubscribe"] ?? "").replace(/^<|>$/g, "")
    const pOne = hdr ? await callPost(post(`/api/unsubscribe${new URL(hdr).search}`, { form: { "List-Unsubscribe": "One-Click" } })) : null
    const pRow = PT.platform_prospects.find((r) => r.email === PROSPECT)
    check("OPT-OUT POSITIVE the platform email's one-click header (no login) records the PLATFORM's opt-out on its prospect record — and writes NO tenant list row and NO cross-tenant platform list row",
      pOne?.status === 200 && !!(pRow?.details as Row | undefined)?.email_opt_out && rows(pmem, "contact_suppression_list").length === 0 && rows(pmem, "platform_suppression_list").length === 0,
      { pOne, details: pRow?.details, tenantRows: rows(pmem, "contact_suppression_list").length, platformRows: rows(pmem, "platform_suppression_list").length })
    const bypasses: Array<[string, Row]> = [
      ["the next platform marketing email (the nudge)", { systemSource: "platform_prospect_nudge" }],
      ["from a different sending address", { systemSource: "platform_prospect_intro", from: "growth@vipagents.test" }],
      ["by a different staff member", { systemSource: "platform_prospect_intro", userId: U_STAFF2 }],
      ["relabelled as the delivery brokerage's newsletter (a different publisher)", { channelPurpose: "campaign", systemSource: "newsletter" }],
      ["the signup-link notice carrying a promotional block (a promotional mix)", { channelPurpose: "transactional", systemSource: "platform_prospect_signup_link", html: `<p>Your signup link: https://vipagents.ai/get-started</p>${promoBlock("<p>Upgrade to the annual plan and save.</p>")}` }],
    ]
    // Each refusal must BE the opt-out (its reason says so) — a refusal for any other reason would prove nothing here.
    const OPT_OUT_REASON = /unsubscribed/i
    const leaked: string[] = [], reasons: Record<string, string> = {}
    for (const [label, v] of bypasses) {
      const before = sentCount()
      const r = await platformSend({ to: PROSPECT, subject: `Following up: ${label}`, ...v })
      reasons[label] = String(r.r?.error ?? r.threw ?? "")
      if (!(r.r?.success === false && sentCount() === before && OPT_OUT_REASON.test(reasons[label]))) leaked.push(label)
    }
    check(`OPT-OUT NEGATIVE the platform opt-out is not bypassed by a different publisher, sender address, staff member, label or a promotional mix (${bypasses.length} variants, zero provider calls, each refused BECAUSE of the opt-out)`, leaked.length === 0, { leaked, reasons })
    const txBefore = sentCount()
    const txOk = await platformSend({ to: PROSPECT, channelPurpose: "transactional", systemSource: "platform_prospect_signup_link", subject: "Your signup link (as requested)", html: "<p>Here is the link you asked for: https://vipagents.ai/get-started</p>" })
    const tenantOwn = await send({ userId: U, to: PROSPECT, channelPurpose: "campaign", systemSource: "newsletter", subject: "Harbor Realty market notes" })
    const other = await platformSend({ to: PROSPECT2, systemSource: "platform_prospect_intro" })
    check("OPT-OUT POSITIVE CONTROL a purely transactional platform email the person asked for still goes; a TENANT's own newsletter (a different sender — OC-21) is not bound by the platform's opt-out; another prospect still gets the platform's email",
      txOk.r?.success === true && tenantOwn.r?.success === true && other.r?.success === true && sentCount() === txBefore + 3, { txOk: txOk.r, tenantOwn: tenantOwn.r, other: other.r })

    // ── a TENANT's opt-out: bound whoever publishes ──
    world()
    const opt = await callPost(post(`/api/unsubscribe`, { json: { token: TOK[C1], c: C1, channel: "email" } }))
    const tenantBypasses: Array<[string, Row]> = [
      ["a different agent of the brokerage", { userId: U_OFFICE, contactId: C1, channelPurpose: "campaign", systemSource: "email_campaign" }],
      ["a different sending address", { contactId: C1, from: "listings@harborrealty.test", channelPurpose: "campaign", systemSource: "email_campaign" }],
      ["a different kind of send (an open-house invitation)", { contactId: C1, systemSource: "open_house_invitation" }],
      ["the bare address with no contact named", { channelPurpose: "campaign", systemSource: "newsletter" }],
      ["platform staff labelling it the platform's email", { userId: U_STAFF, systemSource: "platform_prospect_intro" }],
      ["a tenant user labelling it the platform's email", { systemSource: "platform_prospect_intro" }],
      ["a transactional notice flagged as carrying promotional content (a promotional mix)", { contactId: C1, channelPurpose: "transactional", systemSource: "transaction_parties_notice", promotionalContent: true }],
    ]
    const tLeaked: string[] = [], tReasons: Record<string, string> = {}
    for (const [label, v] of tenantBypasses) {
      const before = sentCount()
      const r = await send({ to: mail(C1), subject: `Spring market: ${label}`, ...v })
      tReasons[label] = String(r.r?.error ?? r.threw ?? "")
      if (!(r.r?.success === false && sentCount() === before && /unsubscribe|opted out|opt-out|suppress/i.test(tReasons[label]))) tLeaked.push(label)
    }
    check(`OPT-OUT NEGATIVE a brokerage contact's opt-out is not bypassed by another agent, sender address, kind of send, bare address, a platform label or a promotional mix (${tenantBypasses.length} variants, zero provider calls, each refused BECAUSE of the opt-out)`,
      opt.status === 200 && tLeaked.length === 0, { opt, tLeaked, tReasons })
    const okBefore = sentCount()
    for (const [label, v] of tenantBypasses.slice(0, 4)) await send({ to: mail(C2), subject: `Spring market: ${label}`, ...v, ...(v.contactId ? { contactId: C2 } : {}) })
    check("OPT-OUT POSITIVE CONTROL the same tenant variants to a contact who did NOT opt out are all sent (the refusals above are the opt-out, not the variants)",
      sentCount() - okBefore === 4, { sent: sentCount() - okBefore })

    // ── OC-13: the correct OFFICE's imprint beside the office's License # ──
    world()
    const off = await send({ userId: U_OFFICE, to: mail(C2), contactId: C2, channelPurpose: "campaign", systemSource: "email_campaign", subject: "Navarre open houses" })
    const ow = lastSent()
    check("OFFICE POSITIVE an office's License # is printed with that OFFICE's legal name beside it (html and text) — the line never reads as the parent brokerage's",
      off.r?.success === true && String(ow?.html).includes("Harbor Realty of Navarre LLC · FL License # CQ2005678") && String(ow?.text).includes("Harbor Realty of Navarre LLC · FL License # CQ2005678"),
      { r: off.r, threw: off.threw, tail: String(ow?.html ?? "").slice(-700) })
    const brk = await send({ to: mail(C3), contactId: C3, channelPurpose: "campaign", systemSource: "email_campaign", subject: "Gulf Coast open houses" })
    check("OFFICE POSITIVE CONTROL the brokerage's own License # carries no office imprint (only where applicable)",
      brk.r?.success === true && String(lastSent()?.html).includes("FL License # CQ1001234") && !/· FL License #/.test(String(lastSent()?.html)), { r: brk.r })
    const noName = await send({ userId: U_NONAME, to: mail(C4), contactId: C4, channelPurpose: "campaign", systemSource: "email_campaign", subject: "Pensacola open houses" })
    check("OFFICE NEGATIVE an office that holds a License # but has NO legal name or DBA on file is REFUSED (its line would read as the brokerage's) — zero provider calls, named in plain English",
      noName.r?.success === false && noName.r?.providerKey === "marketing_footer_gate" && /office's name/.test(String(noName.r?.error)) && !String(noName.r?.error).includes("Pensacola desk"),
      { r: noName.r, threw: noName.threw })

    // ── the platform's own follow-up ladder (it sends on its reviewed raw rail — the footer now rides it) ──
    const LADDER = await load("lib/platform/prospect-followup.ts")
    const sweep = LADDER.runProspectFollowupSweep as undefined | ((svc: MemClient, deps: Row) => Promise<Row>)
    // 159I merge (fixture only): the ladder also HOLDS every real send until the platform's readiness checklist passes (approved
    // opt-in wording, privacy notice, postal address, sender, deployment, signing key — lib/platform/platform-marketing-loop.ts;
    // wave159-i-guard proves the hold). This guard proves the FOOTER, so it hands the sweep a ready verdict, as it hands it the arbiter.
    // 159I P0 (fixture only): the sweep now REFUSES to run without a verified platform initiator, and the follow-up cron hands it the
    // registered automation key only after verifyCronAuth (wave159-i-guard proves the refusal, the registry and the route). This
    // guard stands where that cron stands, so it hands the sweep the same initiator, read from the registry rather than spelled here.
    const LOOP = await load("lib/platform/platform-marketing-loop.ts")
    const initiator = { kind: "platform_automation", key: LOOP.PLATFORM_FOLLOWUP_AUTOMATION_KEY, verifiedBy: "cron_secret" }
    const ladderDeps = { arbitrate: async () => ({ action: "send_now", waitHours: null, decision: null, skippedReason: "the 159E2 guard releases every touch" }), notifyStaff: async () => 0, readiness: { ready: true, checks: [], summary: "Ready to send." }, initiator }
    const runSweep = (mem: MemClient) => sweep ? drive(() => sweep(mem, ladderDeps)) : Promise.resolve({ r: undefined as Row | undefined, threw: "runProspectFollowupSweep absent" })
    {
      const { mem, T } = platformWorld()
      T.platform_prospects[1].details = { email_opt_out: { at: new Date().toISOString(), how: "One-click unsubscribe" } }
      const sw = await runSweep(mem)
      const lw = (G.__E2.sent as Row[]).find((w) => w.to === PROSPECT)
      const lc = decodeSigned(lw)
      check("LADDER POSITIVE the platform's intro goes out with the full PLATFORM footer: its legal name + postal address, the Advertisement label, a one-click opt-out of the platform's kind — and no tenant identity",
        sw.r?.introsSent === 1 && !!lw && String(lw.html).includes(`${PLATFORM_LEGAL}, ${PLATFORM_POSTAL}`) && />Advertisement<\/p>/.test(String(lw.html))
          && (lw.headers as Row | undefined)?.["List-Unsubscribe-Post"] === "List-Unsubscribe=One-Click" && lc?.k === "p" && !tenantLeak(lw),
        { r: sw.r, threw: sw.threw, claim: lc, tail: String(lw?.html ?? "").slice(-800) })
      check("LADDER NEGATIVE a prospect who used the platform's unsubscribe link is not mailed by the ladder (zero provider calls to that address)",
        sw.r?.introsSent === 1 && !(G.__E2.sent as Row[]).some((w) => w.to === PROSPECT2), { r: sw.r, sentTo: (G.__E2.sent as Row[]).map((w) => w.to) })
    }
    {
      const { mem, T } = platformWorld({ name: "VIP Agents" })
      const sw = await runSweep(mem)
      const refusedAudit = (T.superadmin_audit_log ?? []).filter((r) => r.action === "platform_prospect.followup_refused")
      check("LADDER NEGATIVE with no platform postal address on file the intro does NOT go: zero provider calls, the prospect stays 'new' (retried next run, never a fake stamp), the refusal audited",
        sw.r?.introsSent === 0 && sw.r?.footerRefused === 2 && sentCount() === 0 && T.platform_prospects.every((r) => r.status === "new") && refusedAudit.length === 2,
        { r: sw.r, threw: sw.threw, sent: sentCount(), audit: refusedAudit.length })
    }

    // Wiring, on stripped source: the registry and the one assembler; every platform source is classified one way.
    const reg = (CP.TRANSACTIONAL_EMAIL_SOURCES ?? {}) as Record<string, string>
    const platformSources = [...((CP.PLATFORM_EMAIL_SOURCES as Set<string> | undefined) ?? [])]
    check("WIRING every platform email source is classified — a registered transactional source or a commercial one, never neither",
      platformSources.length >= 4 && platformSources.every((src) => !!reg[src] !== !!(CP.COMMERCIAL_EMAIL_SOURCES as Set<string> | undefined)?.has(src)), platformSources)
    const ladderSrc = stripComments(raw("lib/platform/prospect-followup.ts"))
    const rawLadderSend = (src: string) => /sendEmail\(\{[^}]*html:\s*`<p>/.test(src)
    check("WIRING the ladder assembles through the ONE assembler as the platform and never puts a bare paragraph on the wire (stripped source)",
      /\bassembleEmail\(/.test(blankStrings(ladderSrc)) && /publisher:\s*"platform"/.test(ladderSrc) && !rawLadderSend(ladderSrc))
    check("WIRING POSITIVE CONTROL the bare-send finder sees the base spelling",
      rawLadderSend("const sent = await sendEmail({ to: p.email, subject: draft.subject, html: `<p>${draft.body}</p>`, text: draft.body })"))
  }

  // ══ WIRING ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("WIRING — enforced at the ONE dispatcher, not per template (stripped source)")
  {
    const disp = stripComments(raw("lib/providers/dispatch.ts"))
    const body = disp.slice(disp.indexOf("export async function dispatchEmail("), disp.indexOf("export interface DispatchSmsParams"))
    const GATE = /purpose\.commercial\s*&&[^\n]*footer\.missing/
    check("the footer gate lives in dispatchEmail and refuses before the provider call", GATE.test(body) && body.search(GATE) < body.indexOf("messagingSendEmail("))
    check("POSITIVE CONTROL the gate finder sees a planted gate", GATE.test("if (purpose.commercial && (!built || built.footer.missing.length > 0)) {"))
    const consent = raw("lib/kernel/compliance/consent-component.ts")
    const assemble = stripComments(raw("lib/kernel/communications/assemble-email.ts"))
    check("the consent wording's promise (\"every email includes an unsubscribe link and the postal address\") is now kept by the assembler",
      /postal address/i.test(consent) && /from\(['"]brokerages['"]\)/.test(assemble) && /postalAddress/.test(assemble))
  }

  console.log(`\n${passed} passed, ${failed} failed`)
  console.log(failed === 0 ? "WAVE159_E2_PASS" : "WAVE159_E2_FAIL")
  if (failed) for (const f of fails) console.log(`  FAILED: ${f}`)
  console.log(`
BLIND SPOTS
  · The provider adapter is a seam: what reaches SendGrid is the object handed to sendEmail; SendGrid's own header handling, DKIM
    coverage of List-Unsubscribe (RFC 8058 §4) and the Outlook personal-mailbox tier (which cannot carry custom headers) are not driven.
  · Senders that bypass dispatchEmail (the egress allowlist: dunning, digests, staff-to-tenant messages) are not covered here; the
    platform prospect follow-up ladder is (PUBLISHER — it assembles through the one assembler and is driven).
  · Per-topic preferences (newsletter vs alerts) are not offered: an email opt-out stops ALL marketing email (the conservative reading).
  · The transactional registry is a reviewed list; whether each registered source's copy stays transactional is a content question
    the classifier only partly sees (a marked promo block / promotionalContent flag).
  · The content key buckets by UTC day: an identical marketing message re-sent on a later day is a new key by design.
  · A LEAD's footer opt-out is written as inbound_email (lib/lead-intent/lead-opt-out.ts has no footer source), the same spelling as
    an emailed "stop" reply, so it binds transactional email too (over-suppression, the fail-closed side) — not distinguished here.
  · CAMPAIGN AGENT drives the queued-sends path of sendCampaignNow; the segment and subscriber paths share the one resolved person
    (campaignAgentUser) and are held by the stripped-source wiring check, not driven. An agent row with no user_id sends as the
    brokerage (no person to name); whether such rows exist live is not read here.
  · PUBLISHER: the in-memory client does not interpret the ladder's JSON-path query filter (details->email_opt_out); the drive proves
    the ladder's per-row check, the query filter is held by source only. The platform's address-only email still reads the delivery
    brokerage's own suppression list (checkSuppression is keyed by brokerageId) — over-suppression, the safe side, not split here.
  · PUBLISHER: platform staff who are also a tenant's members are held to the platform opt-out on that tenant's ADDRESS-ONLY
    marketing too (the bypass rule cannot tell their two hats apart) — over-suppression, the safe side.
  · The platform's postal address is free text in the brand kit, checked for a numbered street part and a ZIP, not CASS-verified.
  · Per-state License display rules (which states require the line, its wording, its size) are not modelled: the line is shown on
    every brokerage marketing email (the conservative reading) and counsel owns the state list (OWNER-HELD).`)
  process.exit(failed === 0 ? 0 : 1)
}

main().catch((e) => { console.log(`\nGUARD CRASHED: ${(e as Error)?.stack ?? e}`); console.log(`${passed} passed, ${failed + 1} failed`); console.log("WAVE159_E2_FAIL"); process.exit(1) })
