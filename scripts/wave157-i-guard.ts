#!/usr/bin/env tsx
/**
 * scripts/wave157-i-guard.ts — wave 157, lane 157I. WEBSITE VISITOR IDENTIFICATION AS A REAL, FIRST-PARTY CAPABILITY.
 *
 * Owner (2026-11-30): "We are not using or plan to use leadpipe but this is how we can identify anonymous visitor that I want
 * you to include and not dismiss this capability." Decision memo: docs/operations/WAVE157-VISITOR-IDENTITY-DECISION.md.
 * Acceptance tests owned: W157-21, W157-22, W157-23 (directive table) and the 157I canaries (directive line 337).
 *
 * Every rule DRIVES the real product module (imported from ROOT) on the in-memory client (scripts/in-memory-supabase.ts) with
 * the network (globalThis.fetch) and every non-visitor seam replaced by COUNTED stubs. String scans read comment-stripped
 * source (scripts/strip-comments.ts) and carry a positive control.
 *
 * §K  THE SEVEN KINDS are distinct and only first-party kinds may link or create anyone.
 * §A  W157-21 — a return visit from a verified first-party identity links the SAME ONE Contact; a household email / IP, a GPC
 *     browser, an opted-out person and an unconfirmed email link nobody. The four credentials (form entry, consented email,
 *     sealed personal grant, portal seat) all resolve through ONE resolver, inside ONE tenant.
 * §B  W157-22 — opt-out and deletion close every person-derived edge: revocation (driven, and through the DSAR opt-out door,
 *     driven) clears sessions / signals / evidence and cancels the identification-derived newsletter enrollment; the DSAR
 *     erasure deletes the newsletter row; a GPC hit on a linked session records no person-attributed visit; the snippet sends
 *     nothing under GPC and reads only a form the tenant marked.
 * §C  ANONYMOUS BROWSING → AGGREGATE / TOPIC insight through the one topic intake, and NO Raw Lead.
 * §D  W157-23 — the dormant supplier contract with no signed agreement makes ZERO transport calls and is never "connected";
 *     the product (comment-stripped app/ lib/ components/ hooks/ … and package.json) carries no Leadpipe import, token,
 *     network request or customer-facing claim; 0 network calls across every drive.
 * §E  CAPTURE MOMENTS — which exist and reach the one consented creator with a source; known Contact vs new opted-in prospect.
 * §M  The memo states the three truth states and why Wave 156's finding was too categorical.
 *
 * RED AT BASE: W157I_ROOT=<base tree> runs the same checks against the pre-wave tree. A module that did not exist there
 * fails to load — every check that needs it is "absent at base" (counted as failed).
 *
 * BLIND SPOTS (published): the in-memory client has no row security, CHECK, FK or UNIQUE; `update(…, {count:"exact"})` is
 * answered from the fake's write log by this guard's wrapper. The DSAR door runs with the session seat as a fixture and the
 * ledger wrapper as a pass-through. The QR scan route itself is not driven here (scripts/qr-everywhere-guard.ts drives it end to
 * end); its call into the resolver is a stripped-source check. The snippet runs in a stranger's browser and is checked as text,
 * not executed. The Leadpipe census is a NAME census (/leadpipe/i over product source, strings included, comments stripped): a
 * renamed or white-labelled tag is not seen — §D's fetch counter and the dormant contract's zero-call drive are the
 * behavioral half. GPC is read from the `Sec-GPC` header only (no other privacy signal is modeled). The first-party intent
 * watcher's reading of a returning session is a source check of its registry entry, not a drive of the watcher.
 */
import { registerHooks } from "node:module"
import { readFileSync, existsSync, statSync, readdirSync } from "node:fs"
import { pathToFileURL } from "node:url"
import { join } from "node:path"
import { memSupabase, type MemClient, type Row } from "./in-memory-supabase"
import { stripComments } from "./strip-comments"

const WT = process.cwd()
const ROOT = process.env.W157I_ROOT || WT
let passed = 0, failed = 0
const fails: string[] = []
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; console.log(`  ✓ ${name}`) } else { failed++; fails.push(name); console.log(`  ✗ ${name}${detail === undefined ? "" : ` — ${JSON.stringify(detail)?.slice(0, 300)}`}`) }
}
const section = (s: string) => console.log(`\n═══ ${s} ═══`)
const raw = (f: string, root = ROOT): string => { const p = join(root, f); return existsSync(p) ? readFileSync(p, "utf8") : "" }
const code = (f: string, root = ROOT): string => stripComments(raw(f, root))

// ═══ fixture world ═══════════════════════════════════════════════════════════════════════════════════════════════════
const u = (p: string, n: number) => `${p}${String(n).padStart(7, "0")}-0000-4000-8000-000000000157`
const B1 = u("b", 1), B2 = u("b", 2)
const U_BROKER = u("a", 1), U_PORTAL = u("a", 2), U_PORTAL_SHARED = u("a", 3)
const C_ANN = u("c", 1), C_H1 = u("c", 2), C_H2 = u("c", 3), C_BOB = u("c", 4), C_B2 = u("c", 9)
const L_LEE = u("d", 1)
const ANN = "ann@example.test", HOUSE = "family@example.test", LEE = "lee@example.test"
// Dates derived from the run (never a calendar fixture judged against the real clock).
const RUN = Date.now()
const ago = (h: number) => new Date(RUN - h * 3600_000).toISOString()

function world(extra: Record<string, Row[]> = {}, opts: Record<string, unknown> = {}): MemClient {
  return memSupabase({
    brokerages: [{ id: B1, slug: "alpha", name: "Alpha", status: "active", deleted_at: null, website: null }, { id: B2, slug: "beta", name: "Beta", status: "active", deleted_at: null, website: null }],
    brokerage_brand_settings: [{ id: "bbs-1", brokerage_id: B1, website_url: "https://tenant.example" }, { id: "bbs-2", brokerage_id: B2, website_url: "https://other.example" }],
    tenant_custom_domains: [],
    users: [{ id: U_BROKER, brokerage_id: B1, user_type: "broker", email: "broker@alpha.test" }],
    contacts: [
      { id: C_ANN, brokerage_id: B1, email: ANN, phone: null, first_name: "Ann", last_name: "A", contact_user_id: U_PORTAL, opt_out_channels: [] },
      { id: C_H1, brokerage_id: B1, email: HOUSE, phone: null, first_name: "P1", last_name: "H", contact_user_id: U_PORTAL_SHARED },
      { id: C_H2, brokerage_id: B1, email: HOUSE, phone: null, first_name: "P2", last_name: "H", contact_user_id: U_PORTAL_SHARED },
      { id: C_BOB, brokerage_id: B1, email: "bob@example.test", phone: "5551230000", first_name: "Bob", last_name: "B" },
      { id: C_B2, brokerage_id: B2, email: ANN, phone: null, first_name: "Ann-in-B2", last_name: "X", contact_user_id: U_PORTAL },
    ],
    leads: [{ id: L_LEE, brokerage_id: B1, email: LEE, phone: null, is_active: true, contact_id: null, opt_out_channels: [] }],
    website_visitors: [], behavioral_signals: [], site_activity: [], external_behavior: [], raw_scraped_leads: [],
    person_identities: [], person_identity_evidence: [], data_subject_requests: [], audit_log: [],
    contact_consent_events: [], newsletter_subscribers: [], agent_action_ledger: [], content_topic_bank: [], content_topic_sources: [],
    ...extra,
  }, { uuidIds: true, ...opts } as any)
}

// ═══ seams (installed BEFORE any app module loads) ═══════════════════════════════════════════════════════════════════
const G = globalThis as any
G.__W157I = { mem: world() as MemClient, seat: null as string | null, calls: { fetch: 0, kernelEvents: 0, ledger: 0, transport: 0 } }
G.__W157I.svc = () => {
  const m = G.__W157I.mem as MemClient
  return new Proxy(m, { get(t: any, k) {
    if (k === "auth") return { getUser: async () => ({ data: { user: G.__W157I.seat ? { id: G.__W157I.seat, email: "seat@example.test" } : null }, error: null }) }
    if (k !== "from") return t[k]
    return (table: string) => {
      const inner = t.from(table)
      let counted = false
      const wrap: any = new Proxy(inner, { get(bt: any, bk) {
        if (bk === "update") return (p: any, o?: { count?: string }) => { counted = o?.count === "exact"; bt.update(p); return wrap }
        if (bk === "then") return (res: any, rej: any) => bt.then((r: any) => res(counted && r && !r.error ? { ...r, count: m.writes[m.writes.length - 1]?.matched ?? 0 } : r), rej)
        const v = bt[bk]
        return typeof v === "function" ? (...a: unknown[]) => { const out = v.apply(bt, a); return out === bt ? wrap : out } : v
      } })
      return wrap
    }
  } })
}
globalThis.fetch = (async (...a: unknown[]) => { G.__W157I.calls.fetch++; throw new Error(`network refused in proof: ${String(a[0]).slice(0, 80)}`) }) as typeof fetch

const realUrl = (p: string) => pathToFileURL(join(ROOT, p)).href
const OVERRIDE: Record<string, string> = {
  "lib/supabase/service.ts": "export function createServiceClient(){ return globalThis.__W157I.svc() }",
  "lib/supabase/server.ts": "export async function createClient(){ return globalThis.__W157I.svc() }; export async function createServerClient(){ return globalThis.__W157I.svc() }",
  // The person-identity writers stubbed; every other export of the module is the real one (the watcher's chain reads them).
  "lib/kernel/person-identity.ts": "export async function resolvePerson(){ return { ok: false, reason: 'no_identity_anchor' } }; export async function linkPersonEvidence(){ return { ok: true } }",
}
const REPLACE: Record<string, string> = {
  "lib/kernel/index.ts": "export async function processKernelEvent(){ globalThis.__W157I.calls.kernelEvents++; return { ok: true } }",
  // wave 159 (159P): the app's kernel-barrel imports now name the defining module, so processKernelEvent arrives from notification-engine
  "lib/kernel/notification-engine.ts": "export async function processKernelEvent(){ globalThis.__W157I.calls.kernelEvents++; return { ok: true } }",
  // A KEYED ledger: an act with an idempotencyKey / cycle runs once per key and replays after (the live claim → 23505 → replay);
  // an act with neither key runs every time (what the real ledger does without a key).
  "lib/kernel/action-ledger.ts": "const seen = () => (globalThis.__W157I.ledgerKeys ??= new Set()); export async function withActionLedger(m, fn, opts){ globalThis.__W157I.calls.ledger++; const k = !m ? null : m.idempotencyKey ? 'key|' + m.idempotencyKey : (m.cycle && m.subject && m.subject.id) ? [m.brokerageId, m.subject.type, m.subject.id, m.action, m.cycle].join(':') : null; if (k && seen().has(k)) return opts && opts.replay ? opts.replay({ kind: 'replayed' }) : undefined; if (k) seen().add(k); return await fn() }; export async function ledgerSessionAction(_m, fn){ globalThis.__W157I.calls.ledger++; return await fn() }",
  // The product's sealer (AES envelope) replaced by a proof sealer with the same contract (seal / open / isSealed; open → null on junk).
  "lib/security/secret-crypto.ts": "export function encryptSecret(p){ return 'sealed:' + Buffer.from(String(p)).toString('base64') }; export function decryptSecret(s){ try { return typeof s === 'string' && s.startsWith('sealed:') ? Buffer.from(s.slice(7), 'base64').toString() : null } catch { return null } }; export function isEncrypted(v){ return typeof v === 'string' && v.startsWith('sealed:') }",
  "lib/errors/collect-error.ts": "export async function collectError(){ return null }",
}
const BY_SPEC: Record<string, string> = {
  "server-only": "export {}",
  "next/cache": "export function revalidatePath(){}; export function revalidateTag(){}",
  "next/headers": "export async function headers(){ return new Map() }; export async function cookies(){ return { get(){}, getAll(){ return [] } } }",
}
const dataUrl = (c: string) => `data:text/javascript,${encodeURIComponent(c)}`
function aliasPath(rel: string): string | null {
  for (const c of [rel, `${rel}.ts`, `${rel}.tsx`, `${rel}/index.ts`, `${rel}/index.tsx`]) {
    const p = join(ROOT, c)
    if (existsSync(p) && !statSync(p).isDirectory()) return p
  }
  return null
}
registerHooks({
  resolve(spec: string, ctx: any, next: any) {
    if (BY_SPEC[spec] !== undefined) return { url: dataUrl(BY_SPEC[spec]), shortCircuit: true }
    const aliased = spec.startsWith("@/") ? aliasPath(spec.slice(2)) : null
    const r = aliased ? { url: pathToFileURL(aliased).href, shortCircuit: true } : next(spec, ctx)
    if (String(ctx?.parentURL ?? "").startsWith("data:")) return r
    const path = String(r.url ?? "").split("?")[0]
    const rep = Object.keys(REPLACE).find((k) => path === realUrl(k))
    if (rep) return { url: dataUrl(REPLACE[rep]), shortCircuit: true }
    const ov = Object.keys(OVERRIDE).find((k) => path === realUrl(k))
    if (ov) return { url: dataUrl(`export * from ${JSON.stringify(realUrl(ov))}; ${OVERRIDE[ov]}`), shortCircuit: true }
    return r
  },
})

const load = async (p: string): Promise<any> => { try { return await import(pathToFileURL(join(ROOT, p)).href) } catch (e) { return { __loadError: (e as Error).message } } }
function fresh(extra: Record<string, Row[]> = {}, opts: Record<string, unknown> = {}): MemClient { G.__W157I.ledgerKeys = new Set(); G.__W157I.mem = world(extra, opts); return G.__W157I.mem }
const quiet = async (fn: () => Promise<any>): Promise<any> => {
  const w = console.warn, e = console.error, l = console.log
  console.warn = () => {}; console.error = () => {}; console.log = () => {}
  try { return await fn() } finally { console.warn = w; console.error = e; console.log = l }
}
async function drive(fn: () => Promise<any>): Promise<{ r: any; threw: string | null }> {
  try { return { r: await quiet(fn), threw: null } } catch (e) { return { r: undefined, threw: (e as Error)?.message ?? String(e) } }
}
function walk(dir: string, exts: RegExp, out: string[] = []): string[] {
  const p = join(ROOT, dir)
  if (!existsSync(p)) return out
  for (const e of readdirSync(p, { withFileTypes: true })) {
    const rel = `${dir}/${e.name}`
    if (e.isDirectory()) { if (e.name !== "node_modules" && !e.name.startsWith(".")) walk(rel, exts, out) }
    else if (exts.test(e.name)) out.push(rel)
  }
  return out
}
let ipN = 0
const nextIp = () => `203.0.113.${(++ipN % 250) + 1}`
// A proof sealer for the personal grant (the product injects lib/security/secret-crypto.ts; the grant rules are the same).
const sealer = { seal: (p: string) => `sealed:${Buffer.from(p).toString("base64")}`, open: (s: string) => s.startsWith("sealed:") ? Buffer.from(s.slice(7), "base64").toString() : null, isSealed: (v: string) => v.startsWith("sealed:") }

async function main() {
  const { NextRequest } = await import("next/server")
  const resolverMod = await load("lib/lead-intelligence/visitor-identity-resolver.ts")
  const kindsMod = await load("lib/lead-intelligence/visitor-identity-kinds.ts")
  const supplier = await load("lib/lead-intelligence/person-identification-supplier.ts")
  const pixel = await load("app/api/track/pixel/route.ts")
  const identify = await load("app/api/track/identify/route.ts")
  const capture = await load("lib/lead-intelligence/visitor-email-capture.ts")
  const erasure = await load("lib/privacy/visitor-data-erasure.ts")
  const sourcer = await load("lib/lead-pipeline/site-visitor-sourcer.ts")
  const tracked = await load("lib/marketing/tracked-qr.ts")
  const resolve = resolverMod.resolveFirstPartyIdentity as undefined | ((c: any, i: any) => Promise<any>)

  const firePixel = (b: string, s: string, page = "https://tenant.example/listings/12-oak", headers: Record<string, string> = {}, ip?: string) =>
    pixel.GET(new NextRequest(`https://app.test/api/track/pixel?b=${b}&s=${s}&p=${encodeURIComponent(page)}`, { headers: { "x-forwarded-for": ip ?? nextIp(), referer: page, ...headers } }))
  const postIdentify = (body: Record<string, unknown>, headers: Record<string, string> = {}) =>
    identify.POST(new NextRequest("https://app.test/api/track/identify", { method: "POST", body: JSON.stringify(body), headers: { "x-forwarded-for": nextIp(), ...headers } }))
  const row = (s: string) => (G.__W157I.mem.tables.website_visitors as Row[]).find((r) => r.session_id === s)
  const T = () => G.__W157I.mem.tables as Record<string, Row[]>
  const anonSession = (id: string, s: string, extra: Row = {}) => ({ id, brokerage_id: B1, session_id: s, page_url: "https://tenant.example/", contact_id: null, lead_id: null, identified_at: null, first_seen_at: ago(48), last_seen_at: ago(48), ...extra })

  // ═══ §K ═══════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("§K  the seven identity kinds are distinct and never interchangeable")
  const K = kindsMod.VISITOR_IDENTITY_KINDS as Record<string, any> | undefined
  const kindKeys = Object.keys(K ?? {}).sort()
  check("K1 exactly the seven kinds the directive names exist (absent at base)", JSON.stringify(kindKeys) === JSON.stringify(["anonymous_session", "company_ip_match", "deterministic_first_party", "first_party_activity", "offsite_person_intelligence", "probabilistic_vendor_match", "returning_identified_visitor"].sort()), kindKeys)
  const linkers = Object.entries(K ?? {}).filter(([, k]) => k.mayLinkRecord).map(([n]) => n).sort()
  check("K2 only the two FIRST-PARTY person kinds may link a session to a record; none may create a Contact on its own", JSON.stringify(linkers) === JSON.stringify(["deterministic_first_party", "returning_identified_visitor"]) && Object.values(K ?? {}).every((k: any) => k.mayCreateContact === false), linkers)
  check("K3 the vendor match is LICENSED PROVIDER PILOT REQUIRED; company-IP and off-site person intelligence are NOT POSSIBLE / DO NOT CLAIM",
    K?.probabilistic_vendor_match?.truthState === "LICENSED PROVIDER PILOT REQUIRED" && K?.company_ip_match?.truthState === "NOT POSSIBLE / DO NOT CLAIM" && K?.offsite_person_intelligence?.truthState === "NOT POSSIBLE / DO NOT CLAIM")
  check("K4 POSITIVE CONTROL — the linker finder sees a kind that may link (it is not blind)", linkers.length > 0)
  const page = code("app/dashboard/admin/visitor-tracking/page.tsx")
  check("K5 the Website Visitor Tracking page renders the kinds from the one vocabulary and the supplier line from the dormant contract's own status", /VISITOR_IDENTITY_KINDS/.test(page) && /personIdentificationSupplierStatus\(/.test(page))

  // ═══ §A ═══════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("§A  W157-21 — a return visit from a verified first-party identity links the SAME ONE Contact")
  fresh({ website_visitors: [anonSession("wv-1", "sess-ann")] })
  G.__W157I.calls.kernelEvents = 0
  const ia = await drive(() => postIdentify({ sessionId: "sess-ann", email: ANN.toUpperCase() }))
  check("W157-21 POSITIVE a1: a form entry with an email the tenant holds once links the session to that ONE Contact (not the same email in another tenant)", !ia.threw && row("sess-ann")?.contact_id === C_ANN && !!row("sess-ann")?.identified_at && G.__W157I.calls.kernelEvents === 1, ia.threw ?? row("sess-ann"))
  const linkedAt = row("sess-ann")?.identified_at
  const rv = await drive(() => firePixel(B1, "sess-ann", "https://tenant.example/listings/77-pine"))
  check("W157-21 POSITIVE a2: the RETURN visit from that browser refreshes the same row — still that Contact, now on the page they are reading", !rv.threw && row("sess-ann")?.contact_id === C_ANN && row("sess-ann")?.page_url === "https://tenant.example/listings/77-pine" && row("sess-ann")?.identified_at === linkedAt && (T().website_visitors).length === 1, row("sess-ann"))
  const watcher = code("lib/enrichment/first-party-intent-watcher.ts")
  check("W157-21 POSITIVE a3: the existing Contact-activity path reads it — the first-party intent watcher keys website_visitors on contact_id / lead_id by last_seen_at (source)", /table:\s*"website_visitors",\s*ts:\s*"last_seen_at",\s*keys:\s*\[\s*"contact_id",\s*"lead_id"\s*\]/.test(watcher))
  check("a3 CONTROL — that finder sees the shape it looks for", /table:\s*"website_visitors",\s*ts:\s*"last_seen_at",\s*keys:\s*\[\s*"contact_id",\s*"lead_id"\s*\]/.test(`{ table: "website_visitors", ts: "last_seen_at", keys: ["contact_id", "lead_id"] }`))

  // Household: a shared inbox, and the same household IP for two browsers.
  fresh({ website_visitors: [anonSession("wv-h", "sess-house")] })
  await drive(() => postIdentify({ sessionId: "sess-house", email: HOUSE }))
  check("W157-21 NEGATIVE a4: a household email two contacts share links NOBODY (never the first row)", !row("sess-house")?.contact_id && !row("sess-house")?.lead_id && !row("sess-house")?.identified_at, row("sess-house"))
  fresh({ website_visitors: [anonSession("wv-ip1", "sess-ip-ann", { contact_id: C_ANN, identified_at: ago(30) })] })
  const HOUSE_IP = "198.51.100.44"
  await drive(() => firePixel(B1, "sess-ip-ann", "https://tenant.example/a", {}, HOUSE_IP))
  await drive(() => firePixel(B1, "sess-ip-other", "https://tenant.example/b", {}, HOUSE_IP))
  check("W157-21 NEGATIVE a5: a second browser on the SAME household IP stays anonymous — an IP is never a credential", !!row("sess-ip-other") && !row("sess-ip-other")?.contact_id && !row("sess-ip-other")?.identified_at && row("sess-ip-ann")?.contact_id === C_ANN, row("sess-ip-other"))
  fresh({ website_visitors: [anonSession("wv-g", "sess-gpc")] })
  G.__W157I.calls.kernelEvents = 0
  await drive(() => postIdentify({ sessionId: "sess-gpc", email: ANN }, { "sec-gpc": "1" }))
  check("W157-21 NEGATIVE a6: a browser sending Global Privacy Control creates NO link (RED at base: linked)", !row("sess-gpc")?.contact_id && !row("sess-gpc")?.identified_at && G.__W157I.calls.kernelEvents === 0, row("sess-gpc"))
  fresh({ website_visitors: [anonSession("wv-o", "sess-opted")] })
  T().contacts.find((c) => c.id === C_ANN)!.opt_out_channels = ["website_tracking"]
  await drive(() => postIdentify({ sessionId: "sess-opted", email: ANN }))
  check("W157-21 NEGATIVE a7: a person who asked not to be recognized is never linked, even by their own form entry (RED at base: linked)", !row("sess-opted")?.contact_id && !row("sess-opted")?.identified_at, row("sess-opted"))
  fresh({ website_visitors: [anonSession("wv-u", "sess-stranger")] })
  const cB = T().contacts.length, lB = T().leads.length
  await drive(() => postIdentify({ sessionId: "sess-stranger", email: "stranger@example.test" }))
  check("a8 an email the tenant does not hold creates no Contact, no Lead and links nothing (no new person from a typed address)", T().contacts.length === cB && T().leads.length === lB && !row("sess-stranger")?.contact_id)

  // The ONE resolver, each credential driven directly.
  const R = async (b: string | null, credential: any) => (await drive(() => resolve ? resolve(G.__W157I.mem, { brokerageId: b, credential }) : Promise.reject(new Error(resolverMod.__loadError ?? "resolver absent")))).r as any
  fresh()
  const rForm = await R(B1, { kind: "form_entry", email: LEE })
  const rFormB2 = await R(B2, { kind: "form_entry", email: LEE })
  check("a9 resolver form_entry: a Lead's email resolves to that Lead in its tenant, and to NOBODY from another tenant (absent at base)", rForm?.ok === true && rForm.subject?.kind === "lead" && rForm.subject.id === L_LEE && rFormB2?.ok === false && rFormB2.reason === "no_match", { rForm, rFormB2 })
  const rCons = await R(B1, { kind: "consented_email", email: ANN, consentEventId: "cce-1" })
  const rUnconf = await R(B1, { kind: "consented_email", email: ANN, consentEventId: null })
  check("a10 resolver consented_email: with a consent record → that Contact; an UNCONFIRMED email (no consent record) → nobody", rCons?.ok === true && rCons.subject.id === C_ANN && rUnconf?.ok === false && rUnconf.reason === "no_consent_record", { rCons, rUnconf })
  const mint = tracked.mintQrPersonalGrant?.(sealer, { qrCodeId: "qr-1", brokerageId: B1, subject: { kind: "contact", id: C_ANN } })
  const forged = tracked.mintQrPersonalGrant?.(sealer, { qrCodeId: "qr-1", brokerageId: B2, subject: { kind: "contact", id: C_B2 } })
  const rGrant = mint?.ok ? await R(B1, { kind: "personal_grant", grant: mint.grant, qrCodeId: "qr-1", sealer }) : null
  const rOtherCode = mint?.ok ? await R(B1, { kind: "personal_grant", grant: mint.grant, qrCodeId: "qr-2", sealer }) : null
  const rCross = forged?.ok ? await R(B1, { kind: "personal_grant", grant: forged.grant, qrCodeId: "qr-1", sealer }) : null
  check("a11 resolver personal_grant: the tenant's sealed per-recipient grant → that Contact; the grant on another code or minted for another tenant → nobody", rGrant?.ok === true && rGrant.subject.id === C_ANN && rOtherCode?.ok === false && rCross?.ok === false, { rGrant, rOtherCode, rCross })
  const rPortal = await R(B1, { kind: "portal_session", authUserId: U_PORTAL })
  const rPortalShared = await R(B1, { kind: "portal_session", authUserId: U_PORTAL_SHARED })
  check("a12 resolver portal_session: the signed-in seat → its ONE Contact in this tenant (not the same seat's Contact in another tenant); a seat on two contacts → nobody", rPortal?.ok === true && rPortal.subject.id === C_ANN && rPortalShared?.ok === false && rPortalShared.reason === "ambiguous_identifier", { rPortal, rPortalShared })
  fresh({}, { refuse: { contacts: "permission denied (fixture)" } })
  const rRef = await R(B1, { kind: "form_entry", email: ANN })
  check("a13 a refused read links nobody (fail closed — 'could not check' is never 'no one')", rRef?.ok === false && rRef.reason === "lookup_refused", rRef)
  const resolverSrc = code("lib/lead-intelligence/visitor-identity-resolver.ts")
  check("a14 the resolver takes no inferred signal — no IP, device, fingerprint, user agent or geolocation input", resolverSrc.length > 0 && !/\b(ip_?address|ipAddress|fingerprint|device_?id|geoloc|user_?agent|x-forwarded-for)\b/i.test(resolverSrc))
  check("a15 CONTROL — that finder sees an IP-shaped input", /\b(ip_?address|ipAddress|fingerprint|device_?id|geoloc|user_?agent|x-forwarded-for)\b/i.test("function r(ipAddress: string)"))
  const stitched = [["app/api/track/identify/route.ts", "form_entry"], ["lib/lead-intelligence/visitor-email-capture.ts", "consented_email"], ["app/api/qr/scan/route.ts", "personal_grant"]].map(([f, k]) => ({ f, ok: new RegExp(`resolveFirstPartyIdentity\\([\\s\\S]{0,240}kind:\\s*['"]${k}['"]`).test(code(f)) }))
  check("a16 the existing doors are STITCHED through the one resolver (identify → form_entry, consented capture → consented_email, QR scan → personal_grant) (absent at base)", stitched.every((s) => s.ok), stitched)
  check("a17 CONTROL — the stitch finder sees the call shape", new RegExp(`resolveFirstPartyIdentity\\([\\s\\S]{0,240}kind:\\s*['"]form_entry['"]`).test(`await resolveFirstPartyIdentity(sb, { brokerageId, credential: { kind: 'form_entry', email } })`))
  fresh({ behavioral_signals: [{ id: "bs-1", brokerage_id: B1, visitor_id: "v-1", email_captured: null, consent_event_id: null, identified: false, contact_id: null }] })
  T().contact_consent_events.push({ id: "cce-w", brokerage_id: B1, consented: true })
  const cap = await drive(() => capture.captureConsentedVisitorEmail(G.__W157I.mem, { brokerageId: B1, signalId: "bs-1", email: ANN, consent: { consentEventId: "cce-w" }, actorUserId: null }))
  check("a18 the consented capture door (driven) still links its one Contact through the resolver", (cap.r as any)?.stored === true && (cap.r as any)?.identity?.identified === true && T().behavioral_signals[0]?.contact_id === C_ANN, cap.threw ?? cap.r)

  // ═══ §B ═══════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("§B  W157-22 — opt-out and deletion close every person-derived edge")
  const linkedWorld = (annSource = "auto_contact") => fresh({
    website_visitors: [anonSession("wv-a", "s-a", { contact_id: C_ANN, identified_at: ago(10) }), anonSession("wv-l", "s-l", { lead_id: L_LEE, identified_at: ago(9) }), anonSession("wv-bob", "s-bob", { contact_id: C_BOB, identified_at: ago(8) })],
    behavioral_signals: [{ id: "bs-a", brokerage_id: B1, visitor_id: "va", contact_id: C_ANN, identified: true, email_captured: ANN, consent_event_id: "cce-1" }, { id: "bs-bob", brokerage_id: B1, visitor_id: "vb", contact_id: C_BOB, identified: true }],
    person_identity_evidence: [
      { id: "pe-c", brokerage_id: B1, person_id: "p1", entity_type: "contact", entity_id: C_ANN, source: "visitor_identify" },
      { id: "pe-s", brokerage_id: B1, person_id: "p1", entity_type: "behavioral_signal", entity_id: "bs-a", source: "visitor_identify" },
      { id: "pe-cap", brokerage_id: B1, person_id: "p1", entity_type: "contact", entity_id: C_ANN, source: "contact_capture" },
    ],
    newsletter_subscribers: [
      { id: "ns-auto", brokerage_id: B1, contact_id: C_ANN, email: ANN, source: annSource, status: "subscribed", subscribed_at: ago(9.5) },
      { id: "ns-lee-form", brokerage_id: B1, contact_id: null, email: LEE, source: "form", status: "subscribed", subscribed_at: ago(8.5) },
      { id: "ns-bob", brokerage_id: B1, contact_id: C_BOB, email: "bob@example.test", source: "auto_contact", status: "subscribed", subscribed_at: ago(7) },
      { id: "ns-b2", brokerage_id: B2, contact_id: C_B2, email: ANN, source: "auto_contact", status: "subscribed", subscribed_at: ago(7) },
    ],
    // Sequences: one that STARTS on the identification event, one that does not; Ann is in both, Bob in the first.
    campaign_sequences: [{ id: "seq-idf", brokerage_id: B1, trigger_event: "website_visitor_identified", is_active: true }, { id: "seq-cap", brokerage_id: B1, trigger_event: "contact_captured", is_active: true }],
    sequence_enrollments: [
      { id: "en-ann-idf", brokerage_id: B1, sequence_id: "seq-idf", contact_id: C_ANN, status: "active", enrolled_at: ago(9) },
      { id: "en-ann-cap", brokerage_id: B1, sequence_id: "seq-cap", contact_id: C_ANN, status: "active", enrolled_at: ago(9) },
      { id: "en-bob-idf", brokerage_id: B1, sequence_id: "seq-idf", contact_id: C_BOB, status: "active", enrolled_at: ago(7) },
    ],
    contact_suppression_list: [{ id: "sup-ann", brokerage_id: B1, contact_id: C_ANN, email: ANN, channel: "email", reason: "unsubscribe" }],
  })
  linkedWorld()
  const rev = await drive(() => resolverMod.revokeVisitorIdentity ? resolverMod.revokeVisitorIdentity(G.__W157I.mem, { brokerageId: B1, contactIds: [C_ANN], leadIds: [L_LEE] }) : Promise.reject(new Error("revokeVisitorIdentity absent")))
  const t = T()
  const revMem = G.__W157I.mem
  check("W157-22 POSITIVE b1: revocation clears the person's identifier-graph edges — sessions (contact AND lead), visitor signal, visitor-identify evidence — counted (absent at base)",
    (rev.r as any)?.ok === true && !t.website_visitors.find((r) => r.id === "wv-a")?.contact_id && !t.website_visitors.find((r) => r.id === "wv-a")?.identified_at && !t.website_visitors.find((r) => r.id === "wv-l")?.lead_id
    && !t.behavioral_signals.find((r) => r.id === "bs-a")?.contact_id && t.behavioral_signals.find((r) => r.id === "bs-a")?.identified === false
    && !t.person_identity_evidence.some((r) => r.id === "pe-c" || r.id === "pe-s") && (rev.r as any)?.sessionsUnlinked === 2 && (rev.r as any)?.evidenceDeleted === 2, rev.threw ?? rev.r)
  check("W157-22 POSITIVE b2: …and cancels the newsletter enrollment the identification produced; records the opt-out on the Contact and the Lead",
    t.newsletter_subscribers.find((r) => r.id === "ns-auto")?.status === "unsubscribed" && (rev.r as any)?.outreachCancelled === 1
    && (t.contacts.find((r) => r.id === C_ANN)?.opt_out_channels ?? []).includes("website_tracking") && (t.leads.find((r) => r.id === L_LEE)?.opt_out_channels ?? []).includes("website_tracking"), (rev.r as any))
  check("W157-22 b2a (round 2): an EXPLICIT subscription (source form) is kept — withdrawing recognition is not an unsubscribe", t.newsletter_subscribers.find((r) => r.id === "ns-lee-form")?.status === "subscribed" && (rev.r as any)?.outreachKept >= 1, (rev.r as any))
  check("W157-22 b2b (round 2): the sequence that STARTED on the identification is cancelled through the existing door (unenrolled, counted); the person's other sequence and another person's enrollment stay active",
    t.sequence_enrollments.find((r) => r.id === "en-ann-idf")?.status === "unenrolled" && t.sequence_enrollments.find((r) => r.id === "en-ann-cap")?.status === "active" && t.sequence_enrollments.find((r) => r.id === "en-bob-idf")?.status === "active" && (rev.r as any)?.sequencesCancelled === 1, t.sequence_enrollments)
  check("W157-22 b2c (round 2): the suppression list is NEVER reduced by an opt-out (the person's suppression row survives)", t.contact_suppression_list.some((r) => r.id === "sup-ann"))
  linkedWorld("form")
  await drive(() => resolverMod.revokeVisitorIdentity(G.__W157I.mem, { brokerageId: B1, contactIds: [C_ANN], leadIds: [] }))
  const keptExplicit = T().newsletter_subscribers.find((r) => r.id === "ns-auto")?.status
  linkedWorld("auto_lifetime")
  await drive(() => resolverMod.revokeVisitorIdentity(G.__W157I.mem, { brokerageId: B1, contactIds: [C_ANN], leadIds: [] }))
  const cancelledLifetime = T().newsletter_subscribers.find((r) => r.id === "ns-auto")?.status
  linkedWorld("auto_contact")
  T().newsletter_subscribers.find((r) => r.id === "ns-auto")!.subscribed_at = ago(30)
  await drive(() => resolverMod.revokeVisitorIdentity(G.__W157I.mem, { brokerageId: B1, contactIds: [C_ANN], leadIds: [] }))
  const keptOlder = T().newsletter_subscribers.find((r) => r.id === "ns-auto")?.status
  check("W157-22 b2d (round 2): by the live CHECK basis — the Contact's explicit `form` subscription is KEPT, an automatic `auto_lifetime` one made after identification is CANCELLED, and an automatic one made BEFORE the identification (not produced by it) is KEPT",
    keptExplicit === "subscribed" && cancelledLifetime === "unsubscribed" && keptOlder === "subscribed", { keptExplicit, cancelledLifetime, keptOlder })
  G.__W157I.mem = revMem
  check("b3 …and NOTHING of anyone else's: Bob's session / signal / newsletter, the other tenant's subscription, and the non-visitor evidence survive",
    t.website_visitors.find((r) => r.id === "wv-bob")?.contact_id === C_BOB && t.behavioral_signals.find((r) => r.id === "bs-bob")?.contact_id === C_BOB && t.newsletter_subscribers.find((r) => r.id === "ns-bob")?.status === "subscribed" && t.newsletter_subscribers.find((r) => r.id === "ns-b2")?.status === "subscribed" && t.person_identity_evidence.some((r) => r.id === "pe-cap"))
  const wvRelink = anonSession("wv-n", "s-new")
  t.website_visitors.push(wvRelink)
  await drive(() => postIdentify({ sessionId: "s-new", email: ANN }))
  const reGrant = mint?.ok ? await R(B1, { kind: "personal_grant", grant: mint.grant, qrCodeId: "qr-1", sealer }) : null
  check("W157-22 NEGATIVE b4: after revocation NO credential links the person again — a new form entry and their own personal QR grant both stay anonymous", !row("s-new")?.contact_id && reGrant?.ok === false && reGrant.reason === "subject_opted_out", { session: row("s-new"), reGrant })
  linkedWorld()
  const revRef = await drive(() => resolverMod.revokeVisitorIdentity ? resolverMod.revokeVisitorIdentity(world(G.__W157I.mem.tables, { refuse: { newsletter_subscribers: "permission denied (fixture)" } }), { brokerageId: B1, contactIds: [C_ANN], leadIds: [] }) : Promise.reject(new Error("absent")))
  check("b5 a refused statement fails the revocation closed (ok:false) and says how many records were already marked", (revRef.r as any)?.ok === false && typeof (revRef.r as any)?.optOutRecorded === "number", revRef.r ?? revRef.threw)

  // b6 — A RETRY FINISHES THE JOB (found by the PR's automated review, 2026-12-01). "What the identification produced" is found
  // THROUGH the identity edges: the first identified_at on the person's sessions dates the derived outreach, and a signal's
  // contact_id finds its evidence. The routine used to clear those edges BEFORE it looked for the outreach, so a refusal after the
  // unlink left the retry nothing to look through: it found no session, derived nothing, and answered ok with the automatic
  // subscription and the identification-started sequence still active. The edges are now cleared LAST.
  const attemptThenRetry = async (refuse: Record<string, string>) => {
    linkedWorld()
    G.__W157I.mem = world(G.__W157I.mem.tables, { refuse })
    const first = await drive(() => resolverMod.revokeVisitorIdentity(G.__W157I.mem, { brokerageId: B1, contactIds: [C_ANN], leadIds: [] }))
    const mid = JSON.parse(JSON.stringify(G.__W157I.mem.tables)) as Record<string, Row[]>
    G.__W157I.mem = world(G.__W157I.mem.tables)
    const retry = await drive(() => resolverMod.revokeVisitorIdentity(G.__W157I.mem, { brokerageId: B1, contactIds: [C_ANN], leadIds: [] }))
    return { first: first.r as any, retry: retry.r as any, mid, end: T() }
  }
  const nl = await attemptThenRetry({ newsletter_subscribers: "permission denied (fixture)" })
  check("W157-22 b6a: a refusal at the outreach read stops the revocation (ok:false) with the edge it still needs IN PLACE — the session keeps its identified_at; the opt-out marker is already recorded",
    nl.first?.ok === false && !!nl.mid.website_visitors.find((r) => r.id === "wv-a")?.identified_at && nl.mid.website_visitors.find((r) => r.id === "wv-a")?.contact_id === C_ANN
    && (nl.mid.contacts.find((r) => r.id === C_ANN)?.opt_out_channels ?? []).includes("website_tracking"), { first: nl.first, session: nl.mid.website_visitors.find((r) => r.id === "wv-a") })
  check("W157-22 NEGATIVE b6b: the RETRY answers ok only with the derived outreach actually cancelled — the automatic subscription unsubscribed (1), the identification-started sequence unenrolled (1) — and then the edges cleared",
    nl.retry?.ok === true && nl.retry.outreachCancelled === 1 && nl.retry.sequencesCancelled === 1
    && nl.end.newsletter_subscribers.find((r) => r.id === "ns-auto")?.status === "unsubscribed" && nl.end.sequence_enrollments.find((r) => r.id === "en-ann-idf")?.status === "unenrolled"
    && !nl.end.website_visitors.find((r) => r.id === "wv-a")?.contact_id && !nl.end.website_visitors.find((r) => r.id === "wv-a")?.identified_at
    && nl.end.newsletter_subscribers.find((r) => r.id === "ns-bob")?.status === "subscribed" && nl.end.sequence_enrollments.find((r) => r.id === "en-bob-idf")?.status === "active", { retry: nl.retry })
  const ev = await attemptThenRetry({ person_identity_evidence: "permission denied (fixture)" })
  check("W157-22 NEGATIVE b6c: a refusal at the evidence delete leaves the SIGNAL edge in place, so the retry still finds and deletes the signal's visitor-identify evidence (and only that source's)",
    ev.first?.ok === false && ev.mid.behavioral_signals.find((r) => r.id === "bs-a")?.contact_id === C_ANN
    && ev.retry?.ok === true && ev.retry.evidenceDeleted === 2 && !ev.end.person_identity_evidence.some((r) => r.id === "pe-c" || r.id === "pe-s") && ev.end.person_identity_evidence.some((r) => r.id === "pe-cap")
    && !ev.end.behavioral_signals.find((r) => r.id === "bs-a")?.contact_id && ev.retry.signalsUnlinked === 1 && ev.retry.sessionsUnlinked === 1, { first: ev.first, retry: ev.retry })
  // CONTROL — the state the OLD order left behind after a refusal (session edges already cleared, outreach untouched): the routine
  // answers ok, cancels nothing, and the subscription stays active. So "ok" alone is not the evidence b6b reads, and b6b cannot
  // pass on an order that clears the edges first.
  linkedWorld()
  for (const r of T().website_visitors) if (r.id === "wv-a") { r.contact_id = null; r.identified_at = null }
  const oldOrder = await drive(() => resolverMod.revokeVisitorIdentity(G.__W157I.mem, { brokerageId: B1, contactIds: [C_ANN], leadIds: [] }))
  check("W157-22 b6d CONTROL: with the session edge already cleared the routine answers ok with 0 cancelled and the automatic subscription still active — the defect b6b exists to refuse",
    (oldOrder.r as any)?.ok === true && (oldOrder.r as any)?.outreachCancelled === 0 && (oldOrder.r as any)?.sequencesCancelled === 0 && T().newsletter_subscribers.find((r) => r.id === "ns-auto")?.status === "subscribed", oldOrder.r)

  // The DSAR opt-out door, driven.
  const dsar = await load("app/actions/privacy/data-subject-requests.ts")
  const dsarWorld = (opts: Record<string, unknown> = {}) => {
    linkedWorld()
    T().data_subject_requests.push(
      { id: "dsr-opt", brokerage_id: B1, subject_email: ANN, identity_verified: true, request_type: "opt_out_sharing", status: "received" },
      { id: "dsr-unv", brokerage_id: B1, subject_email: ANN, identity_verified: false, request_type: "opt_out_sale", status: "received" },
      { id: "dsr-b2", brokerage_id: B2, subject_email: ANN, identity_verified: true, request_type: "opt_out_sale", status: "received" },
    )
    if (Object.keys(opts).length > 0) G.__W157I.mem = world(T(), opts)
    G.__W157I.seat = U_BROKER
  }
  dsarWorld()
  const fo = await drive(() => dsar.fulfillOptOutRequestAction ? dsar.fulfillOptOutRequestAction("dsr-opt") : Promise.reject(new Error("fulfillOptOutRequestAction absent")))
  const reqOpt = T().data_subject_requests.find((r) => r.id === "dsr-opt")
  check("W157-22 POSITIVE b6: a verified opt-out request (DRIVEN through the DSAR door) unlinks the subject and is closed fulfilled with what was done (RED at base: no fulfillment door existed)",
    (fo.r as any)?.ok === true && reqOpt?.status === "fulfilled" && !T().website_visitors.find((r) => r.id === "wv-a")?.contact_id && /website recognition stopped/.test(String(reqOpt?.response_summary ?? "")), fo.threw ?? fo.r)
  check("b7a (round 2): the DSAR opt-out door also cancels the identification-started sequence, keeps the other one, and keeps the suppression row",
    T().sequence_enrollments.find((r) => r.id === "en-ann-idf")?.status === "unenrolled" && T().sequence_enrollments.find((r) => r.id === "en-ann-cap")?.status === "active" && T().contact_suppression_list.some((r) => r.id === "sup-ann") && /suppression list was not reduced/.test(String(reqOpt?.response_summary ?? "")))
  check("b7 …and leaves the same email in ANOTHER tenant untouched", T().contacts.find((r) => r.id === C_B2)?.opt_out_channels === undefined && T().newsletter_subscribers.find((r) => r.id === "ns-b2")?.status === "subscribed")
  dsarWorld()
  const fu = await drive(() => dsar.fulfillOptOutRequestAction ? dsar.fulfillOptOutRequestAction("dsr-unv") : Promise.reject(new Error("absent")))
  const fx = await drive(() => dsar.fulfillOptOutRequestAction ? dsar.fulfillOptOutRequestAction("dsr-b2") : Promise.reject(new Error("absent")))
  check("W157-22 NEGATIVE b8: an UNVERIFIED request and ANOTHER tenant's request are refused and change nothing", (fu.r as any)?.ok === false && (fx.r as any)?.ok === false && /Forbidden/.test(String((fx.r as any)?.error)) && T().website_visitors.find((r) => r.id === "wv-a")?.contact_id === C_ANN, { fu: fu.r ?? fu.threw, fx: fx.r ?? fx.threw })
  dsarWorld({ refuse: { website_visitors: "permission denied (fixture)" } })
  const fr = await drive(() => dsar.fulfillOptOutRequestAction ? dsar.fulfillOptOutRequestAction("dsr-opt") : Promise.reject(new Error("absent")))
  check("b9 a refused unlink keeps the request OPEN and says so (never a silent close)", (fr.r as any)?.ok === false && T().data_subject_requests.find((r) => r.id === "dsr-opt")?.status === "received", fr.r ?? fr.threw)
  dsarWorld(); G.__W157I.seat = null
  const fa = await drive(() => dsar.fulfillOptOutRequestAction ? dsar.fulfillOptOutRequestAction("dsr-opt") : Promise.reject(new Error("absent")))
  check("b10 CONTROL — with no session the door refuses and unlinks nothing (the drive reaches the real role gate)", (fa.r as any)?.ok === false && T().website_visitors.find((r) => r.id === "wv-a")?.contact_id === C_ANN, fa.r ?? fa.threw)
  G.__W157I.seat = null

  // Deletion: the erasure closes the newsletter outreach too.
  linkedWorld()
  const er = await drive(() => erasure.eraseVisitorDataForSubject(G.__W157I.mem, { brokerageId: B1, contactIds: [C_ANN], email: ANN.toUpperCase() }))
  check("W157-22 POSITIVE b11: a right-to-delete erasure deletes the subject's newsletter row with the visitor rows, counted (RED at base: the subscription — and the sends — survived erasure)",
    (er.r as any)?.ok === true && !T().newsletter_subscribers.some((r) => r.id === "ns-auto") && (er.r as any)?.deleted?.newsletter_subscribers === 1 && !T().website_visitors.some((r) => r.id === "wv-a"), er.threw ?? er.r)
  check("b12a (round 2): erasure follows the existing DSR rules — the suppression row is RETAINED (so the erased person is never re-contacted)", T().contact_suppression_list.some((r) => r.id === "sup-ann"))
  check("b12 …another person's and another tenant's subscriptions survive the erasure", T().newsletter_subscribers.some((r) => r.id === "ns-bob") && T().newsletter_subscribers.some((r) => r.id === "ns-b2"))

  // GPC on a return visit.
  fresh({ website_visitors: [anonSession("wv-r", "s-ret", { contact_id: C_ANN, identified_at: ago(20), page_url: "https://tenant.example/old" })] })
  await drive(() => firePixel(B1, "s-ret", "https://tenant.example/listings/new-one", { "sec-gpc": "1" }))
  check("W157-22 NEGATIVE b13: a GPC hit on a session linked to a person records NO person-attributed visit (RED at base: the person's page was refreshed)", row("s-ret")?.page_url === "https://tenant.example/old", row("s-ret"))
  await drive(() => firePixel(B1, "s-anon-gpc", "https://tenant.example/listings/9", { "sec-gpc": "1" }))
  check("b14 CONTROL — an ANONYMOUS session under GPC is still counted as anonymous (the pixel is not simply dead)", !!row("s-anon-gpc") && !row("s-anon-gpc")?.contact_id)
  const pageRaw = raw("app/dashboard/admin/visitor-tracking/page.tsx")
  const snippet = /const snippet = [\s\S]*?<\/script>`/.exec(pageRaw)?.[0] ?? ""
  check("W157-22 NEGATIVE b15: the snippet sends NOTHING when the browser has Global Privacy Control (RED at base)", /if\(navigator\.globalPrivacyControl\)return;/.test(snippet))
  check("b16 the snippet reads ONLY a form the tenant marked data-vip-identify — no covert listener on every form (RED at base)", /hasAttribute\('data-vip-identify'\)\)return;/.test(snippet))
  check("b17 CONTROL — both finders see their shapes, and the snippet was found", snippet.length > 200 && /if\(navigator\.globalPrivacyControl\)return;/.test("if(navigator.globalPrivacyControl)return;") && /hasAttribute\('data-vip-identify'\)\)return;/.test("if(!f.hasAttribute||!f.hasAttribute('data-vip-identify'))return;"))
  const rowActions = code("app/dashboard/admin/privacy/requests/dsar-row-actions.tsx")
  check("b18 the DSAR queue offers the opt-out door for opt_out_sale / opt_out_sharing (it had no surface)", /fulfillOptOutRequestAction\(/.test(rowActions) && /"opt_out_sale",\s*"opt_out_sharing"/.test(rowActions))


  // ═══ §G ═══════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("§G  ROUND 2 — the personal link (email / SMS / portal hand-off): the SAME sealed grant, the one verifier, forwarding-safe")
  const siteLink = await load("lib/lead-intelligence/personal-site-link.ts")
  const W = siteLink.withPersonalSiteGrant as undefined | ((db: any, i: any, d?: any) => Promise<any>)
  const P = (i: any) => (W ? drive(() => W(G.__W157I.mem, i)) : Promise.resolve({ r: { ok: false, reason: "absent" }, threw: "absent" }))
  const grantOf = (url: string) => { try { return new URL(url).searchParams.get("vipg") } catch { return null } }
  fresh({ website_visitors: [anonSession("wv-g1", "s-mail"), anonSession("wv-g2", "s-bob-dev", { contact_id: C_BOB, identified_at: ago(5) }), anonSession("wv-g3", "s-fwd"), anonSession("wv-g4", "s-gpc2"), anonSession("wv-g5", "s-bad")] })
  const ml = (await P({ brokerageId: B1, contactId: C_ANN, url: "https://tenant.example/listings/9?utm_source=email" })).r as any
  const g1 = ml?.ok ? grantOf(ml.url) : null
  check("g1 the outbound helper withPersonalSiteGrant puts ONE sealed grant on a link to the tenant's own site; the link names no Contact id (absent at base)", !!g1 && /^sealed:/.test(g1) && !String(ml.url).includes(C_ANN) && /utm_source=email/.test(ml.url), ml)
  const foreign = (await P({ brokerageId: B1, contactId: C_ANN, url: "https://evil.example/" })).r as any
  const crossT = (await P({ brokerageId: B1, contactId: C_B2, url: "https://tenant.example/" })).r as any
  check("g2 the helper refuses another site (a person's token never goes to someone else's site) and another tenant's Contact", foreign?.ok === false && foreign.reason === "not_tenant_site" && crossT?.ok === false && crossT.reason === "contact_not_in_tenant", { foreign, crossT })
  G.__W157I.calls.kernelEvents = 0
  const opened = g1 ? await drive(() => postIdentify({ sessionId: "s-mail", grant: g1 })) : { r: undefined, threw: "no grant" }
  const body = opened.r ? await (opened.r as any).json() : null
  check("W157-21 g3: the recipient opens their own link → their browser is linked to that ONE Contact; the answer reveals nothing (constant)", row("s-mail")?.contact_id === C_ANN && G.__W157I.calls.kernelEvents === 1 && JSON.stringify(body) === JSON.stringify({ ok: true }), opened.threw ?? row("s-mail"))
  await drive(() => firePixel(B1, "s-mail", "https://tenant.example/listings/10"))
  check("g4 …and their later visits from that browser read as theirs", row("s-mail")?.contact_id === C_ANN && row("s-mail")?.page_url === "https://tenant.example/listings/10")
  if (g1) await drive(() => postIdentify({ sessionId: "s-bob-dev", grant: g1 }))
  check("W157-21 NEGATIVE g5: a FORWARDED link opened on a device already linked to someone else → zero links, no overwrite", row("s-bob-dev")?.contact_id === C_BOB, row("s-bob-dev"))
  if (g1) await drive(() => postIdentify({ sessionId: "s-fwd", grant: g1 }))
  check("W157-21 NEGATIVE g6: the same link opened in a SECOND fresh browser (already bound elsewhere — the holder is ambiguous) → zero links", !row("s-fwd")?.contact_id && !row("s-fwd")?.identified_at, row("s-fwd"))
  const SCOPE = tracked.SITE_LINK_GRANT_SCOPE ?? "site-link"
  const exp = tracked.mintQrPersonalGrant?.(sealer, { qrCodeId: SCOPE, brokerageId: B1, subject: { kind: "contact", id: C_ANN }, nowMs: RUN - 40 * 86_400_000 })
  const otherT = tracked.mintQrPersonalGrant?.(sealer, { qrCodeId: SCOPE, brokerageId: B2, subject: { kind: "contact", id: C_B2 } })
  const qrScope = tracked.mintQrPersonalGrant?.(sealer, { qrCodeId: "qr-1", brokerageId: B1, subject: { kind: "contact", id: C_ANN } })
  const bad: string[] = []
  const cases: Array<[string, string | null | undefined]> = [["expired", exp?.grant], ["tampered", g1 ? g1.slice(0, -4) + "AAAA" : null], ["other tenant", otherT?.grant], ["a QR grant used as a site link", qrScope?.grant], ["junk", "not-a-grant"]]
  for (const [label, gr] of cases) {
    if (!gr) { bad.push(`${label}: not minted`); continue }
    G.__W157I.mem.tables.website_visitors = G.__W157I.mem.tables.website_visitors.map((r: Row) => r.session_id === "s-bad" ? { ...r, contact_id: null, identified_at: null } : r)
    await drive(() => postIdentify({ sessionId: "s-bad", grant: gr }))
    if (row("s-bad")?.contact_id) bad.push(label)
  }
  check("W157-21 NEGATIVE g7: an expired, tampered, other-tenant, wrong-scope (QR) or junk token is refused — zero links", bad.length === 0, bad)
  const fresh2 = (await P({ brokerageId: B1, contactId: C_ANN, url: "https://tenant.example/" })).r as any
  if (fresh2?.ok) await drive(() => postIdentify({ sessionId: "s-gpc2", grant: grantOf(fresh2.url) }, { "sec-gpc": "1" }))
  check("g8 a GPC browser opening a personal link is not linked", !!fresh2?.ok && !row("s-gpc2")?.contact_id)
  T().contacts.find((c) => c.id === C_ANN)!.opt_out_channels = ["website_tracking"]
  const optLink = (await P({ brokerageId: B1, contactId: C_ANN, url: "https://tenant.example/" })).r as any
  const minted = tracked.mintQrPersonalGrant?.(sealer, { qrCodeId: SCOPE, brokerageId: B1, subject: { kind: "contact", id: C_ANN } })
  G.__W157I.mem.tables.website_visitors.push(anonSession("wv-g6", "s-opt"))
  if (minted?.ok) await drive(() => postIdentify({ sessionId: "s-opt", grant: minted.grant }))
  check("g9 an opted-out person gets no personal link from the helper, and a grant minted before the opt-out links nothing", optLink?.ok === false && optLink.reason === "contact_opted_out" && !row("s-opt")?.contact_id, { optLink, row: row("s-opt") })
  check("g10 ONE token format and ONE verifier: the site link is the personal QR grant under the site-link scope, opened by the same resolver", tracked.SITE_LINK_GRANT_SCOPE === "site-link" && /mintQrPersonalGrant\(/.test(code("lib/lead-intelligence/personal-site-link.ts")) && /kind:\s*'personal_grant',\s*grant,\s*qrCodeId:\s*SITE_LINK_GRANT_SCOPE/.test(code("app/api/track/identify/route.ts")))
  const snip2 = /const snippet = [\s\S]*?<\/script>`/.exec(raw("app/dashboard/admin/visitor-tracking/page.tsx"))?.[0] ?? ""
  check("g11 the snippet removes the token from the address bar first, and hands it over only after the pixel answered, never under GPC", /searchParams\.delete\('vipg'\);history\.replaceState/.test(snip2) && /im\.onload=function\(\)\{\s*if\(!g\|\|navigator\.globalPrivacyControl\)return;/.test(snip2))
  const handoff = await load("app/actions/portal-site-handoff.ts")
  fresh({ portal_contact_invites: [] })
  G.__W157I.seat = U_PORTAL
  const ho = await drive(() => handoff.portalSiteHandoffLinkAction ? handoff.portalSiteHandoffLinkAction(C_ANN) : Promise.reject(new Error("absent")))
  G.__W157I.seat = U_BROKER
  const hs = await drive(() => handoff.portalSiteHandoffLinkAction ? handoff.portalSiteHandoffLinkAction(C_ANN) : Promise.reject(new Error("absent")))
  G.__W157I.seat = null
  check("g12 the signed-in client's portal hand-off returns a personal link to the tenant's registered site, the notice visibly PENDING COUNSEL (absent at base)", (ho.r as any)?.ok === true && (ho.r as any)?.personal === true && /^https:\/\/tenant\.example\/\?vipg=sealed/.test((ho.r as any)?.url ?? "") && /PENDING COUNSEL/.test((ho.r as any)?.notice ?? ""), ho.r ?? ho.threw)
  check("g13 a staff seat viewing the portal cannot mint the client's link (it would identify the wrong person)", (hs.r as any)?.ok === false, hs.r ?? hs.threw)

  // ═══ §R ═══════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("§R  ROUND 2 — the returning visitor reaches the arbiter, specific to what they looked at")
  const watcher2 = await load("lib/enrichment/first-party-intent-watcher.ts")
  if (watcher2.__loadError) console.log("  [watcher load error] " + String(watcher2.__loadError).slice(0, 400))
  const arb = await load("lib/ai-isa/followup-arbiter.ts")
  const engaged: string[] = []
  const respond = (svc: any, input: any) => arb.respondToLifeChangeSignal(svc, input, {
    recordSignal: async (p: any) => { const tb = (svc.tables.signal_reactivations ??= []); const id = `sr-${tb.length + 1}`; tb.push({ id, brokerage_id: p.brokerageId, contact_id: p.contactId ?? null, lead_id: p.leadId ?? null, signal_type: p.signalType, signal_data: p.signalData }); return { id } },
    engage: async (p: any) => { engaged.push(p.contactId); return { success: true, channel: "email" } },
  })
  const rWorld = () => fresh({
    website_visitors: [
      anonSession("wv-r1", "s-ann-hv", { contact_id: C_ANN, identified_at: ago(400), page_url: "https://tenant.example/home-value", last_seen_at: ago(1) }),
      anonSession("wv-r2", "s-bob-l", { contact_id: C_BOB, identified_at: ago(400), page_url: "https://tenant.example/listings/12-oak", last_seen_at: ago(1) }),
      anonSession("wv-r3", "s-anon-r", { page_url: "https://tenant.example/listings/77", last_seen_at: ago(1) }),
    ],
    property_alerts: [{ id: "pa-bob", brokerage_id: B1, contact_id: C_BOB, alert_name: "3-bed in Pace", is_active: true, created_at: ago(100) }],
    signal_reactivations: [], saved_properties: [], property_views: [], client_portal_activity: [], portal_access_logs: [],
  })
  rWorld()
  const wRun = () => drive(() => watcher2.watchFirstPartyIntent(G.__W157I.mem, B1, { now: new Date(RUN) }, { respond, dormancy: { staleDays: 30, lifetimeStaleDays: 90 } }))
  const w1 = await wRun()
  const sigs = (T().signal_reactivations ?? []) as Row[]
  const annSig = sigs.find((r) => r.contact_id === C_ANN), bobSig = sigs.find((r) => r.contact_id === C_BOB)
  check("r1 an identified return visit reaches the ONE life-change responder → the AI ISA's governed engagement for that Contact (driven)", (w1.r as any)?.routed === 2 && engaged.includes(C_ANN) && engaged.includes(C_BOB), w1.threw ?? w1.r ?? watcher2.__loadError ?? arb.__loadError)
  check("r2 SPECIFIC to what they looked at: the home-value reader is answered as home-sale interest, the listing reader as buying intent on THEIR saved search (absent at base)",
    annSig?.signal_type === "home_sale_interest" && annSig?.signal_data?.focus?.page_kind === "home_value" && bobSig?.signal_type === "search_portal_activity" && bobSig?.signal_data?.focus?.saved_search?.id === "pa-bob", { annSig, bobSig })
  const arbSrc = code("lib/ai-isa/followup-arbiter.ts")
  check("r3 …and the arbiter's own table turns those kinds into different experiences: home_sale → the market update, buying → matching properties",
    arb.LIFE_CHANGE_SIGNAL_KINDS?.home_sale_interest === "home_sale" && arb.LIFE_CHANGE_SIGNAL_KINDS?.search_portal_activity === "buying"
    && /case "home_sale":\s*push\("market_update"/.test(arbSrc) && /case "buying":\s*if \(buyerish \|\| segmentsUnknown\) push\("properties"/.test(arbSrc))
  check("r4 an ANONYMOUS visit reaches none of it — no signal, no engagement for a session that names nobody", engaged.length === 2 && sigs.every((r) => r.contact_id === C_ANN || r.contact_id === C_BOB))
  const w2 = await wRun()
  check("r5 the same visit seen again does not start a second, parallel touch — the watcher's one ledger claim per party / signal / day replays", (w2.r as any)?.routed === 0 && (w2.r as any)?.replayed === 2 && engaged.length === 2, w2.r)
  check("r6 suppression and channel permission still govern: the responder's only outreach door is engageContact (NBA hard stops → arbiter → consent-gated dispatch); the watcher sends nothing itself",
    /engageContact\(p\)/.test(arbSrc) && !/\b(dispatchEmail|dispatchSms|sendEmail|sendSms)\s*\(/.test(code("lib/enrichment/first-party-intent-watcher.ts")))
  rWorld(); engaged.length = 0
  await drive(() => resolverMod.revokeVisitorIdentity(G.__W157I.mem, { brokerageId: B1, contactIds: [C_ANN], leadIds: [] }))
  const w3 = await wRun()
  check("r7 a person who revoked recognition is not reached by their own later visits (their sessions are no longer theirs)", !engaged.includes(C_ANN) && engaged.includes(C_BOB), { engaged, r: w3.r })

  // ═══ §H ═══════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("§H  ROUND 2 — one path for an identified visit (reconciled with lane 157H)")
  const ext = code("lib/intent/external-activity.ts")
  const callsH = [...walk("app", /\.(ts|tsx)$/), ...walk("lib", /\.(ts|tsx)$/)].filter((f) => f !== "lib/intent/external-activity.ts" && /first_party_identified_visit/.test(code(f)))
  check("h1 no 157I code sends an identified visit through 157H's entry (nothing outside it names first_party_identified_visit) — the watcher is the one person-level path, nothing is counted twice", callsH.length === 0, callsH)
  check("h2 …and the watcher calls no external-activity entry; its website_visitors read is the one person-level reader", !/trackExternalActivity|external-activity/.test(code("lib/enrichment/first-party-intent-watcher.ts")) && /table:\s*"website_visitors"/.test(code("lib/enrichment/first-party-intent-watcher.ts")))
  check("h3 CONTROL — the census reads 157H's file (present, and it admits that family name)", ext.length > 0 && /first_party_identified_visit/.test(ext))

  // ═══ §C ═══════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("§C  anonymous browsing → aggregate / topic insight, never a Raw Lead")
  const now = new Date(RUN)
  const anonRows: Row[] = []
  for (let i = 0; i < 4; i++) anonRows.push({ id: `wv-t${i}`, brokerage_id: B1, session_id: `sess-t${i}`, page_url: `https://tenant.example/listings/${10 + i}-oak?email=ann%40example.test`, referrer: null, time_on_page_seconds: 120, first_seen_at: ago(1), last_seen_at: ago(0.5), utm_source: null, utm_medium: null, utm_campaign: null, agent_id: null, contact_id: null, lead_id: null, identified_at: null })
  anonRows.push({ id: "wv-nb", brokerage_id: B1, session_id: "sess-nb", page_url: "https://tenant.example/neighborhoods/east-hill", referrer: null, time_on_page_seconds: 120, first_seen_at: ago(1), last_seen_at: ago(0.5), utm_source: null, utm_medium: null, utm_campaign: null, agent_id: null, contact_id: null, lead_id: null, identified_at: null })
  fresh({ website_visitors: anonRows })
  const sv = await drive(() => sourcer.sourceSiteVisitorIntent(G.__W157I.mem, B1, { now }))
  const svr = sv.r as any
  const listingIdea = (svr?.topicIdeas ?? []).find((x: any) => /tour homes for sale/i.test(x.title))
  check("c1 anonymous sessions produce a usable TOPIC idea — 'touring homes' with a measured count of 4 sessions, first-party rights (absent at base)", !!listingIdea && listingIdea.evidence?.value === 4 && listingIdea.rights === "first_party" && listingIdea.sourceKind === "site_interest_first_party", svr?.topicIdeas ?? sv.threw)
  check("c2 a page kind below the privacy floor (1 neighborhood session < 3) becomes no topic", !(svr?.topicIdeas ?? []).some((x: any) => /East Hill/.test(x.title)))
  check("c3 NO Raw Lead: records stay empty; nothing returned names a session or carries the typed email from a page's query string", Array.isArray(svr?.records) && svr.records.length === 0 && !JSON.stringify(svr ?? {}).includes("sess-t0") && !JSON.stringify(svr ?? {}).includes("ann%40example.test"))
  const intakeMod = await load("lib/content-intel/topic-intake.ts")
  const ti = listingIdea ? await drive(() => intakeMod.intakeTopicIdeas(G.__W157I.mem, { brokerageId: B1, ideas: svr.topicIdeas, now })) : { r: undefined, threw: "no idea" }
  check("c4 the idea passes THE one topic intake into this tenant's topic pool (driven) — not excluded as personal data or noise", (ti.r as any)?.inserted >= 1 && T().content_topic_bank.some((r) => r.brokerage_id === B1 && /tour homes/i.test(String(r.topic_title))), ti.threw ?? ti.r)
  const cron = code("app/api/cron/lead-scraping/route.ts")
  check("c5 the lead-scraping cron hands the sourcer's topic ideas to intakeTopicIdeas (the aggregate is no longer only logged)", /topicIdeas\s*\}\s*=\s*await sourceSiteVisitorIntent/.test(cron) && /intakeTopicIdeas\(supabase,\s*\{\s*brokerageId:\s*market\.brokerage_id,\s*ideas:\s*topicIdeas/.test(cron))
  check("c6 CONTROL — that finder sees the call shape", /intakeTopicIdeas\(supabase,\s*\{\s*brokerageId:\s*market\.brokerage_id,\s*ideas:\s*topicIdeas/.test(`await intakeTopicIdeas(supabase, { brokerageId: market.brokerage_id, ideas: topicIdeas })`))

  // ═══ §D ═══════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("§D  W157-23 — missing vendor licence → zero external person-match calls; no Leadpipe anywhere in the product")
  const transport = async () => { G.__W157I.calls.transport++; return { supplierKey: "fixture", rawScore: 0.99, candidateCount: 1, supplierRecordRef: "r-1", observedAt: new Date(RUN).toISOString() } }
  const goodSite = { brokerageId: B1, siteHost: "tenant.example", noticeVersion: "v1", consentPromptBeforeLoad: true }
  const req = { supplierKey: "fixture", brokerageId: B1, site: goodSite, visitorConsented: true, gpc: false, signals: [{ kind: "page_category", value: "listing" }] }
  G.__W157I.calls.transport = 0
  const none = await drive(() => supplier.requestSupplierPersonMatch ? supplier.requestSupplierPersonMatch(req, { transport, now }) : Promise.reject(new Error("dormant contract absent")))
  check("W157-23 POSITIVE d1: with NO signed agreement the supplier door makes ZERO transport calls and says why (absent at base)", (none.r as any)?.called === false && (none.r as any)?.reason === "no_signed_agreement" && G.__W157I.calls.transport === 0, none.r ?? none.threw)
  check("d2 the agreement record is EMPTY and production has NO transport; tenants are never shown it as connected", Array.isArray(supplier.SIGNED_SUPPLIER_AGREEMENTS) && supplier.SIGNED_SUPPLIER_AGREEMENTS.length === 0 && supplier.PRODUCTION_SUPPLIER_TRANSPORT === null && supplier.personIdentificationSupplierStatus?.(B1, now)?.connected === false)
  const fixtureAgreement = { supplierKey: "fixture", agreementRef: "CONTRACT-FIXTURE", signedAt: new Date(RUN).toISOString(), multiTenantResaleRights: true, dataProcessingAgreement: true, noGraphReuse: true, deletionPropagationDays: 30, counselReviewRef: "COUNSEL-FIXTURE", independentAccuracy: { studyRef: "STUDY-FIXTURE", personLevelPrecision: 0.97, falsePositiveRate: 0.01, householdConfusionRate: 0.01, sampleSize: 500 }, costPerMatchUsd: 0.2, pilot: { tenantIds: [B1], endsAt: new Date(RUN + 30 * 86_400_000).toISOString(), maxMatches: 100 } }
  G.__W157I.calls.transport = 0
  const ok = await drive(() => supplier.requestSupplierPersonMatch(req, { transport, now, agreements: [fixtureAgreement] }))
  check("d3 POSITIVE CONTROL — a fully signed, independently proven, piloted fixture agreement DOES reach the transport once (the door is not dead), and the answer is EVIDENCE only: it may not link, create a Contact or start outbound",
    (ok.r as any)?.called === true && G.__W157I.calls.transport === 1 && (ok.r as any)?.evidence?.identityKind === "probabilistic_vendor_match" && (ok.r as any)?.evidence?.mayLinkRecord === false && (ok.r as any)?.evidence?.mayCreateContact === false && (ok.r as any)?.evidence?.mayStartOutbound === false, ok.r ?? ok.threw)
  G.__W157I.calls.transport = 0
  const refusals: string[] = []
  for (const [label, r2, ag] of [
    ["gpc", { ...req, gpc: true }, [fixtureAgreement]],
    ["no consent", { ...req, visitorConsented: false }, [fixtureAgreement]],
    ["other tenant site", { ...req, site: { ...goodSite, brokerageId: B2 } }, [fixtureAgreement]],
    ["tenant not in pilot", { ...req, brokerageId: B2, site: { ...goodSite, brokerageId: B2 } }, [fixtureAgreement]],
    ["forbidden raw IP signal", { ...req, signals: [{ kind: "raw_ip_address", value: "198.51.100.1" }] }, [fixtureAgreement]],
    ["vendor-claimed accuracy only", req, [{ ...fixtureAgreement, independentAccuracy: { ...fixtureAgreement.independentAccuracy, falsePositiveRate: 0.2 } }]],
    ["no resale rights", req, [{ ...fixtureAgreement, multiTenantResaleRights: false }]],
  ] as Array<[string, any, any[]]>) {
    const o = await drive(() => supplier.requestSupplierPersonMatch(r2, { transport, now, agreements: ag }))
    if ((o.r as any)?.called !== false) refusals.push(label)
  }
  check("d4 each missing condition alone (GPC, consent, site authorization, tenant isolation, minimization, independent accuracy, resale rights) is refused with ZERO calls", refusals.length === 0 && G.__W157I.calls.transport === 0, { leaked: refusals, calls: G.__W157I.calls.transport })
  const household = await drive(() => supplier.requestSupplierPersonMatch(req, { transport: async () => { G.__W157I.calls.transport++; return { supplierKey: "fixture", rawScore: 0.99, candidateCount: 2, supplierRecordRef: "r-2", observedAt: new Date(RUN).toISOString() } }, now, agreements: [fixtureAgreement] }))
  check("d5 a household answer (two candidates for one browser) is dropped — no evidence at all", (household.r as any)?.evidence === null && (household.r as any)?.dropped === "household_ambiguous")

  // The Leadpipe census — product source, comments stripped, strings INCLUDED (a URL or a token is a string).
  const LEADPIPE = /leadpipe/i
  const PRODUCT_DIRS = ["app", "lib", "components", "hooks", "contexts", "constants", "services", "types", "remotion", "workflows", "public", "styles"]
  const productFiles = PRODUCT_DIRS.flatMap((d) => walk(d, /\.(ts|tsx|js|jsx|mjs|cjs|json|html|txt|css|md)$/))
  const hits: string[] = []
  for (const f of productFiles) {
    const src = /\.(ts|tsx|js|jsx|mjs|cjs)$/.test(f) ? code(f) : raw(f)
    if (LEADPIPE.test(src)) hits.push(f)
  }
  for (const f of ["package.json", "next.config.ts", "vercel.json", "proxy.ts"]) if (LEADPIPE.test(raw(f))) hits.push(f)
  check(`W157-23 NEGATIVE d6: no Leadpipe import, token, network request, script or customer-facing claim in the product (${productFiles.length} files scanned + package.json / next.config / vercel.json / proxy)`, hits.length === 0 && productFiles.length > 1000, hits.slice(0, 8))
  check("d7 POSITIVE CONTROL — the census DOES see an import, a network request, a token and a UI claim, and does NOT see a comment",
    LEADPIPE.test(stripComments(`import { Leadpipe } from "@leadpipe/sdk"`)) && LEADPIPE.test(stripComments(`await fetch("https://api.leadpipe.com/v1/identify")`)) && LEADPIPE.test(stripComments(`const LEADPIPE_API_KEY = process.env.X`)) && LEADPIPE.test(stripComments(`<p>Powered by Leadpipe identity graph</p>`)) && !LEADPIPE.test(stripComments(`// the owner excluded leadpipe\nconst x = 1`)))
  check("d8 0 network calls across every drive in this guard (counted fetch)", G.__W157I.calls.fetch === 0, G.__W157I.calls.fetch)

  // ═══ §E ═══════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("§E  first-party capture moments — which exist, and each reaches the one consented creator with a source")
  const MOMENTS: Array<{ moment: string; file: string | null; source: RegExp | null; note: string }> = [
    { moment: "saved-search / listing alert", file: "lib/kernel/lead-magnets.ts", source: /source:\s*input\.source\s*\?\?\s*CONTACT_SOURCE_LEAD_MAGNET/, note: "lead magnet type listing_alert" },
    { moment: "home-value request", file: "app/actions/home-value-lead.ts", source: /source:\s*"home_value_form"/, note: "" },
    { moment: "event RSVP / open-house sign-in", file: "app/api/open-house/attend/route.ts", source: /source:\s*"open_house"/, note: "" },
    { moment: "QR neighbourhood / piece landing", file: "app/api/qr/submit/route.ts", source: /source:\s*'qr_scan'/, note: "" },
    { moment: "ask a local agent (widget callback)", file: "app/api/widget/live-agent-request/route.ts", source: /source:\s*"website_widget_callback"/, note: "" },
    { moment: "ask a local agent (agent profile)", file: "app/actions/agent-public-profile.ts", source: /source:\s*"agent_public_profile"/, note: "" },
    { moment: "buyer criteria (portal inquiry)", file: "lib/lead-pipeline/portal-lead-intake.ts", source: /source:\s*"portal_lead"/, note: "" },
  ]
  const missing = MOMENTS.filter((m) => { const s = m.file ? code(m.file) : ""; return !(/captureConsentedContact\(/.test(s) && (!m.source || m.source.test(s))) })
  check(`e1 every existing capture moment (${MOMENTS.length}) calls THE one consented creator (captureConsentedContact) with its capture source`, missing.length === 0, missing.map((m) => m.moment))
  const calc = code("app/actions/calculators.ts")
  check("e2 calculators are NOT a capture moment by owner ruling (public calculators stay anonymous) and the seller net sheet requires sign-in — neither is claimed as a lead magnet", /stays anonymous/.test(raw("app/actions/calculators.ts")) && /Sign in to use this calculator/.test(calc))
  // ALREADY TRUE (survivor): the one consented creator reports a known Contact (`merged`) vs a NEW opted-in prospect
  // (`created`), and its result carries the consent ids it wrote. Source-checked on its result type and its write path.
  const creator = code("lib/contact-pipeline/contact-capture.ts")
  check("e3 known existing Contact vs new opted-in prospect: the one consented creator's own result distinguishes `merged` from `created` and carries the consent record ids (survivor, already true)",
    /action\?:\s*'created'\s*\|\s*'merged'/.test(creator) && /consentEventIds:\s*\{\s*phone:\s*string\s*\|\s*null;\s*email:\s*string\s*\|\s*null\s*\}/.test(creator))
  check("e4 CONTROL — that finder sees the result shape", /action\?:\s*'created'\s*\|\s*'merged'/.test(`action?: 'created' | 'merged'`))
  const resolverCode = code("lib/lead-intelligence/visitor-identity-resolver.ts")
  check("e5 the resolver itself never creates a person — it names no insert into contacts / leads (absent at base)", resolverCode.length > 0 && !/from\(\s*["'](contacts|leads)["']\s*\)\s*\.(insert|upsert)\(/.test(resolverCode))
  check("e6 CONTROL — the insert finder sees an insert", /from\(\s*["'](contacts|leads)["']\s*\)\s*\.(insert|upsert)\(/.test(`client.from("contacts").insert({})`))

  // ═══ §M ═══════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("§M  the decision memo")
  const memo = raw("docs/operations/WAVE157-VISITOR-IDENTITY-DECISION.md")
  check("m1 the memo states the three truth states", /ALREADY VERIFIED FIRST-PARTY/.test(memo) && /LICENSED PROVIDER PILOT REQUIRED/.test(memo) && /NOT POSSIBLE \/ DO NOT CLAIM/.test(memo))
  check("m2 it says why Wave 156's finding was too categorical about the category and still right about production rights today, and that vendor match rates are not accuracy evidence", /too categorical/i.test(memo) && /production rights/i.test(memo) && /not accuracy evidence/i.test(memo))

  console.log(`\n${"═".repeat(72)}\nWAVE 157I VISITOR IDENTITY — ${passed} passed, ${failed} failed  (root: ${ROOT === WT ? "worktree" : ROOT})`)
  if (failed > 0) for (const f of fails) console.log(`  · ${f}`)
  console.log(failed === 0 ? "WAVE157_I_PASS" : "WAVE157_I_FAIL")
  console.log("BLIND SPOTS: no row security / CHECK / FK in the fake; DSAR door with a fixture seat and a pass-through ledger; QR scan route source-checked here (driven by test:qr-everywhere); snippet checked as text; Leadpipe census is a name census; GPC read from Sec-GPC only; the intent watcher's reading of a return visit is source-checked.")
  process.exit(failed > 0 ? 1 : 0)
}

main().catch((e) => { console.error(e); console.log("WAVE157_I_FAIL"); process.exit(1) })
