#!/usr/bin/env tsx
/**
 * scripts/wave159-y9-guard.ts — WAVE 159 · ROUND Y · LANE Y9: immutable legal versions, append-only acceptance receipts (DG-04),
 * the two unchecked communication boxes with ONE named sender (addendum §4, owner ruling Q4), and the consent screen rendered.
 *
 * DRIVES THE REAL product doors of the tree at W159Y9_ROOT (default: this tree) over scripts/in-memory-supabase.ts, so the same
 * file run against the unfixed tree shows which negatives were admitted there. No live database, no provider call, no send: the
 * kernel event bus, the client welcome and the portal invite are counted stubs; global fetch throws and is counted.
 *
 *   G159-N18 (DG-04) — app/actions/public/tos-acceptance.ts (the sign-in banner's check / accept and the person's own log),
 *     lib/legal/subscription-agreement.ts platformLegalDocuments, scripts/generate-platform-legal-texts.ts (on a COPY of the
 *     drafts in os.tmpdir()). POSITIVE: two published versions of one document with distinct fingerprints; a person holding the
 *     v1 receipt is asked for v2, accepts, and both receipts stand and read back correctly in their own log. NEGATIVES: a text
 *     changed under a published label is refused at run time and by the generator; a receipt of another text under the current
 *     label blocks acceptance and nothing is written; a repeat acceptance never rewrites the first receipt.
 *   G159-N23 — app/actions/agent-public-profile.ts captureProfileLead (the /p/[agentSlug] form's door) → C8
 *     (lib/contact-pipeline/contact-capture.ts) → the one consent reader (lib/kernel/compliance/require-contact-consent.ts
 *     readPromotionalContactDecision); app/actions/superadmin/platform-growth.ts requestPlatformDemoAction (the platform's own
 *     form). POSITIVE: Box A, Box B and the marketing-email choice record separate rows naming the tenant business, the exact text,
 *     its hash and version, the unchecked → checked event, recipient, IP / browser; a STOP withdraws. NEGATIVES: a page that named
 *     another sender (another tenant, or the platform) records no permission; a phone number alone, or half of Box B, authorizes
 *     no marketing call or text; the demo tenant's seeded contacts are not evidenced; the platform form's choices land on the
 *     platform prospect row only, never as a tenant's consent.
 *   G159-N24 (SSR half) — app/components/forms/ConsentBoxes.tsx rendered with react-dom/server for a tenant and for the platform:
 *     both boxes unchecked and labelled, the right sender, the legal links, COUNSEL REVIEW REQUIRED, the retired business name
 *     nowhere. The RENDERED half (Chromium, desktop and phone, the chat bubble and Box B) is scripts/wave159-y9-render.ts.
 *
 * Run:          NODE_OPTIONS=--max-old-space-size=3072 npx tsx scripts/wave159-y9-guard.ts
 * Red at base:  W159Y9_ROOT=<unfixed tree> NODE_OPTIONS=--max-old-space-size=3072 npx tsx scripts/wave159-y9-guard.ts
 */
import { registerHooks } from "node:module"
import { readFileSync, existsSync, statSync, mkdtempSync, mkdirSync, readdirSync, writeFileSync, rmSync, copyFileSync } from "node:fs"
import { pathToFileURL } from "node:url"
import { join, dirname } from "node:path"
import { tmpdir } from "node:os"
import { memSupabase, type MemClient, type Row } from "./in-memory-supabase"
import { stripComments } from "./strip-comments"
import { mentionsFigure, figureFinderControl } from "./figure-absence"

const ROOT = process.env.W159Y9_ROOT || process.cwd()
let passed = 0, failed = 0
const fails: string[] = []
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; console.log(`  ✓ ${name}`) }
  else { failed++; fails.push(name.slice(0, 90)); console.log(`  ✗ ${name}${detail === undefined ? "" : ` — ${String(typeof detail === "string" ? detail : JSON.stringify(detail)).slice(0, 600)}`}`) }
}
const section = (s: string) => console.log(`\n═══ ${s} ═══`)
const has = (f: string) => existsSync(join(ROOT, f))
const raw = (f: string) => { const p = join(ROOT, f); return existsSync(p) && !statSync(p).isDirectory() ? readFileSync(p, "utf8") : "" }

// ── seams (installed BEFORE any product module loads) ───────────────────────────────────────────────────────────────────────
const G = globalThis as any
G.__Y9 = { mem: null as MemClient | null, user: null as { id: string; email: string } | null, headers: {} as Record<string, string>, events: 0, welcomes: 0, invites: 0, fetches: 0 }
const S = "globalThis.__Y9"
G.fetch = async (u: unknown) => { G.__Y9.fetches++; throw new Error(`SIMULATED: no network in the Y9 guard (${String(u)})`) }
const BY_SPEC: Record<string, string> = {
  "server-only": "export {}",
  "next/cache": "export function revalidatePath(){}; export function revalidateTag(){}; export function unstable_noStore(){}; export function unstable_cache(f){ return f }",
  "next/headers": `export async function headers(){ return new Map(Object.entries(${S}.headers ?? {})) }; export async function cookies(){ return { get(){}, getAll(){ return [] }, set(){}, delete(){} } }`,
  "@/lib/supabase/service": `export function createServiceClient(){ return ${S}.mem }`,
  "@/lib/supabase/server": `export async function createClient(){ const m = ${S}.mem; return { from: (t) => m.from(t), auth: { getUser: async () => ({ data: { user: ${S}.user ?? null }, error: null }) } } }; export { createClient as createServerClient }`,
  "@/lib/kernel/emit": `export async function emitKernelEvent(){ ${S}.events++; return { inserted: false, lifecycleEventId: null, fanOutOk: true, error: null } }; export function asWriteResult(){ return { data: null, error: null } }`,
  "@/lib/kernel/client-welcome": `export const WELCOME_RATIONALE_TAG = 'client_welcome_v1'; export function resolveWelcomeManagers(){ return [] }; export async function ensureClientWelcome(){ ${S}.welcomes++; return { state: 'sent' } }`,
  "@/lib/portal/portal-invite-core": `export async function createSystemPortalInvite(){ ${S}.invites++; return { ok: true } }`,
}
const dataUrl = (c: string) => `data:text/javascript,${encodeURIComponent(c)}`
function aliasPath(rel: string): string | null {
  const bases = rel.startsWith("components/") ? [`app/${rel}`, rel] : [rel]
  for (const b of bases) for (const c of [b, `${b}.ts`, `${b}.tsx`, `${b}/index.ts`, `${b}/index.tsx`]) { const p = join(ROOT, c); if (existsSync(p) && !statSync(p).isDirectory()) return p }
  return null
}
registerHooks({
  resolve(spec: string, ctx: any, next: any) {
    if (BY_SPEC[spec] !== undefined) return { url: dataUrl(BY_SPEC[spec]), shortCircuit: true }
    const aliased = spec.startsWith("@/") ? aliasPath(spec.slice(2)) : null
    // handed on (not short-circuited) so tsx's own resolver still marks a .tsx file for its loader
    return aliased ? next(pathToFileURL(aliased).href, ctx) : next(spec, ctx)
  },
})
const REAL = { warn: console.warn, error: console.error, log: console.log }
let quietDepth = 0
const quiet = async <T = any>(fn: () => Promise<T> | T): Promise<T> => {
  if (process.env.W159Y9_DEBUG) return fn()
  if (quietDepth++ === 0) { console.warn = () => {}; console.error = () => {}; console.log = () => {} }
  try { return await fn() } finally { if (--quietDepth === 0) { console.warn = REAL.warn; console.error = REAL.error; console.log = REAL.log } }
}
async function drive<T = any>(fn: () => Promise<T>): Promise<{ r: T | undefined; threw: string | null }> {
  try { return { r: await quiet(fn), threw: null } } catch (e) { return { r: undefined, threw: String((e as Error)?.message ?? e).slice(0, 300) } }
}
const load = async (p: string): Promise<any> => { if (!has(p)) return { __err: `${p} does not exist in ${ROOT}` }; try { return await quiet(() => import(pathToFileURL(join(ROOT, p)).href)) } catch (e) { return { __err: String((e as Error)?.message ?? e).slice(0, 300) } } }

// ── fixtures (all SIMULATED; every name is fake; no date is compared with the real clock) ─────────────────────────────────────
const U = (n: number) => `00000000-0000-4000-8000-${n.toString(16).padStart(12, "0")}`
const T1 = U(0xa1), T_DEMO = U(0xa2)
const AG1 = U(0xa101), U_AG1 = U(0xa102), AG_D = U(0xa201), U_AG_D = U(0xa202)
const PERSON = { id: U(0xb1), email: "pat.person@example.test" }
const OTHER = { id: U(0xb2), email: "other.person@example.test" }
const TENANT_BRAND = "Harbor Realty (fake)"
const OTHER_BRAND = "Cove Street Homes (fake)"
const PHONE = "+13055550123"
const CALLING = "calling_texting_consent_terms"
/** A fixed number recorded as the browser's tick time — evidence only, never compared with the clock. */
const TICK_AT = 1_765_300_000_000
const RUN_HEADERS = { "x-forwarded-for": "198.51.100.23", "user-agent": "y9-guard-browser/1.0 (SIMULATED)" }
// THE RETIRED NAMES, assembled from fragments so this file does not carry them either (the owner's never-hardcode list).
const RETIRED_NAMES = [["Your Home Sold", " Guaranteed"], ["The Kl", "ing Group"], ["AX", "EN Realty"], ["Deb", "orah Kl", "ing"]].map((f) => f.join(""))
const retiredNamesIn = (text: string): string[] => RETIRED_NAMES.filter((n) => mentionsFigure(text.toLowerCase(), n.toLowerCase()))
const SNAKE = /\b[a-z]+(?:_[a-z0-9]+)+\b/

function tosWorld(receipts: Row[]): MemClient {
  return memSupabase({
    platform_settings: [{ id: U(0xa0), tos_version: "2026-07-01", product_brand: null }],
    platform_tos_acceptances: receipts.map((r, i) => ({ id: U(0xc00 + i), ip_address: "192.0.2.50", user_agent: "earlier-browser/1.0", accepted_at: `2026-11-0${i + 1}T12:00:00.000Z`, ...r })),
    platform_contract_templates: [], superadmin_audit_log: [], agent_action_ledger: [],
    users: [
      { id: PERSON.id, email: PERSON.email, user_type: "broker_owner", platform_role: null, brokerage_id: T1 },
      { id: OTHER.id, email: OTHER.email, user_type: "agent", platform_role: null, brokerage_id: T1 },
    ],
    brokerages: [{ id: T1, name: TENANT_BRAND }],
  }, { uuidIds: true, stampCreatedAt: true, unique: { platform_tos_acceptances: [["email", "tos_version"]], agent_action_ledger: [["idempotency_key"]] } })
}
function captureWorld(extra: Record<string, Row[]> = {}): MemClient {
  return memSupabase({
    brokerages: [{ id: T1, name: TENANT_BRAND, is_demo: false }],
    agents: [{ id: AG1, brokerage_id: T1, user_id: U_AG1, is_active: true, status: "active", created_at: "2026-01-01T00:00:00Z" }],
    users: [{ id: U_AG1, first_name: "Ann", last_name: "Agent", brokerage_id: T1, user_type: "agent" }],
    contacts: [], leads: [], contact_consent_events: [], lead_enrichment_queue: [], manager_signals: [], agent_action_ledger: [], lifecycle_events: [],
    manager_completions: [], person_identities: [], person_identity_evidence: [], lead_score_history: [], assignment_rules: [], transactions: [],
    activities: [], notifications: [], protected_research_attributes: [], privacy_acceptances: [], people: [], platform_contract_templates: [], self_heal_events: [],
    ...extra,
  }, { uuidIds: true, stampCreatedAt: true, unique: { agent_action_ledger: [["idempotency_key"]], contact_consent_events: [["brokerage_id", "idempotency_key"]] } })
}
const T = (t: string): Row[] => ((G.__Y9.mem as MemClient | null)?.tables[t] ?? []) as Row[]

async function main() {
  console.log(`wave159-y9-guard — ROOT ${ROOT}`)
  check("POSITIVE CONTROL the figure finder sees a figure in data and not inside a minted id", figureFinderControl())
  check("POSITIVE CONTROL the retired-name finder catches each assembled name in a specimen (and nothing in a clean sentence)",
    RETIRED_NAMES.every((n) => retiredNamesIn(`Sold by ${n} last spring.`).length === 1) && retiredNamesIn(`Sold by ${TENANT_BRAND} last spring.`).length === 0)

  const agreement = await load("lib/legal/subscription-agreement.ts")
  const gen = await load("lib/legal/platform-legal-texts.generated.ts")
  const tos = await load("app/actions/public/tos-acceptance.ts")
  const texts: any[] = Array.isArray(gen.PLATFORM_LEGAL_TEXTS) ? gen.PLATFORM_LEGAL_TEXTS : []
  const pubs: any[] = Array.isArray(gen.PLATFORM_LEGAL_PUBLISHED_VERSIONS) ? gen.PLATFORM_LEGAL_PUBLISHED_VERSIONS : []
  const cur = texts.find((t) => t.key === CALLING)
  const hash: (t: string) => string = typeof agreement.agreementContentHash === "function" ? agreement.agreementContentHash : () => ""
  const keyOf = (label: string, sha: string) => `${CALLING}@${label}#${sha.slice(0, 12)}`
  check("[load] the acceptance door, the agreement module and the generated texts load from ROOT",
    typeof tos.acceptCurrentTosAsCurrentUserAction === "function" && typeof agreement.platformLegalDocuments === "function" && !!cur, { tos: tos.__err, agreement: agreement.__err, gen: gen.__err })
  const savedEnv = { VERCEL_ENV: process.env.VERCEL_ENV, NODE_ENV: process.env.NODE_ENV }
  delete process.env.VERCEL_ENV
  if (process.env.NODE_ENV === "production") delete (process.env as any).NODE_ENV

  // ════ G159-N18 ══════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("G159-N18 POSITIVE — two immutable versions of one document; the v1 receipt stands, v2 is asked for, accepted, both read back")
  // DERIVED, never pinned: v2 = the version served now; v1 = an earlier PUBLISHED version of the same document with another text.
  const v2 = cur ? pubs.find((p) => p.key === CALLING && p.versionLabel === cur.versionLabel) : null
  const v1 = cur ? pubs.find((p) => p.key === CALLING && p.versionLabel !== cur.versionLabel && p.sha256 !== cur.sha256) : null
  check(`N18-P1 the published record holds two versions of the Calling and Texting Consent Terms with distinct fingerprints (v1 ${v1?.versionLabel ?? "absent"}, v2 ${v2?.versionLabel ?? "absent"}), v2 is the text served and its fingerprint is its own words`,
    !!v1 && !!v2 && v1.sha256 !== v2.sha256 && v2.sha256 === cur?.sha256 && hash(cur?.text ?? "") === cur?.sha256, { published: pubs.filter((p) => p.key === CALLING), served: cur ? { label: cur.versionLabel, sha: cur.sha256 } : null })
  if (v1 && cur && typeof tos.checkCurrentUserTosStatusAction === "function") {
    const v1Key = keyOf(v1.versionLabel, v1.sha256), v2Key = keyOf(cur.versionLabel, cur.sha256)
    G.__Y9.mem = tosWorld([{ email: PERSON.email, tos_version: v1Key, content_sha256: v1.sha256 }])
    G.__Y9.user = PERSON
    G.__Y9.headers = { "x-forwarded-for": "203.0.113.41", "user-agent": "person-browser/2.0" }
    const v1Before = JSON.stringify(T("platform_tos_acceptances").find((r) => r.tos_version === v1Key))
    const s1 = await quiet(() => tos.checkCurrentUserTosStatusAction())
    check(`N18-P2 the person holding the v1 receipt is asked for exactly v2 (${cur.title}, version ${cur.versionLabel}) by title and version`,
      s1?.ok === true && s1.needsAcceptance === true && (s1.documents ?? []).length === 1 && s1.documents[0].title === cur.title && s1.documents[0].versionLabel === cur.versionLabel, s1)
    const acc = await quiet(() => tos.acceptCurrentTosAsCurrentUserAction())
    const v2Row = T("platform_tos_acceptances").find((r) => r.tos_version === v2Key)
    check("N18-P3 the person's own click appends the v2 receipt (exact fingerprint, their address and browser) and the v1 receipt is byte-for-byte as it was",
      acc?.ok === true && JSON.stringify(T("platform_tos_acceptances").find((r) => r.tos_version === v1Key)) === v1Before && v2Row?.email === PERSON.email && v2Row?.content_sha256 === cur.sha256 && v2Row?.ip_address === "203.0.113.41" && v2Row?.user_agent === "person-browser/2.0",
      { acc, rows: T("platform_tos_acceptances").map((r) => r.tos_version) })
    const ev = T("superadmin_audit_log").find((r) => r.action === "platform_tos.accepted")?.details?.acceptance_event
    check("N18-P4 the acceptance EVENT names the tenant of the session, the person, the source, the exact document version and fingerprint, and that it is append-only",
      !!ev && ev.tenant_id === T1 && ev.actor_user_id === PERSON.id && ev.source === "reacceptance_banner" && ev.append_only === true
      && (ev.documents ?? []).some((d: any) => d.document_kind === CALLING && d.version === cur.versionLabel && d.sha256_text_hash === cur.sha256 && typeof d.terms_presented?.href === "string")
      && !!ev.click_evidence && typeof ev.acceptance_timestamp === "string", ev)
    const s2 = await quiet(() => tos.checkCurrentUserTosStatusAction())
    check("N18-P5 once accepted, the person is no longer asked for any document", s2?.ok === true && (s2.documents ?? []).length === 0, s2)
    const mine = await quiet(() => tos.listTosAcceptancesAction(200, "mine"))
    const byKey = (k: string) => (mine?.rows ?? []).find((r: any) => r.tos_version === k)
    check("N18-P6 the person's own log reads BOTH receipts correctly: v1 as an earlier version, v2 as the text served now — by title and version, never an internal key",
      mine?.ok === true && byKey(v1Key)?.fingerprint === "earlier_version" && byKey(v1Key)?.document === `${cur.title} (version ${v1.versionLabel})`
      && byKey(v2Key)?.fingerprint === "match" && byKey(v2Key)?.document === `${cur.title} (version ${cur.versionLabel})`
      && (mine.rows as any[]).every((r) => !SNAKE.test(String(r.document ?? ""))), mine?.rows ?? mine)
  } else check("N18-P2..P6 the v1 → v2 acceptance could not be driven (no earlier published version in this tree — absent at base)", false)

  section("G159-N18 NEGATIVES — a changed text under a published label; a receipt of another text; a repeat acceptance")
  if (cur && typeof agreement.platformLegalDocuments === "function") {
    const editedText = `${cur.text}\n\nAn added sentence that changes the published text.`
    const edited = texts.map((t) => (t.key === CALLING ? { ...t, text: editedText, sha256: hash(editedText) } : t))
    const clean = agreement.platformLegalDocuments(texts, pubs)
    const tampered = agreement.platformLegalDocuments(edited, pubs)
    check("N18-N1 POSITIVE CONTROL the served texts, checked against the published record, verify", clean?.ok === true, clean?.error)
    check("N18-N1 NEGATIVE (red at base) a text edited while reusing its published version label — even with its fingerprint recomputed to match — is a deployment error that blocks acceptance",
      tampered?.ok === false && /deployment error/.test(String(tampered?.error)) && /calling_texting_consent_terms/.test(String(tampered?.error)), tampered)
    const unlisted = agreement.platformLegalDocuments(texts.map((t) => (t.key === CALLING ? { ...t, versionLabel: "v2099-01-01-unpublished" } : t)), pubs)
    check("N18-N1 NEGATIVE a version label the published record never saw (a hand-edited module) is refused too", unlisted?.ok === false && /published record/.test(String(unlisted?.error)), unlisted)
  } else check("N18-N1 the run-time join could not be loaded", false)

  // The generator, on a COPY of the drafts and the module in os.tmpdir() (the repository is never written).
  const genScript = await load("scripts/generate-platform-legal-texts.ts")
  const folder: string = genScript.LEGAL_SET_FOLDER ?? "docs/legal/drafts/v2026-12-07"
  const generatedPath: string = genScript.GENERATED_PATH ?? "lib/legal/platform-legal-texts.generated.ts"
  if (typeof genScript.generatePlatformLegalTexts === "function" && has(folder)) {
    const tmp = mkdtempSync(join(tmpdir(), "wave159-y9-legal-"))
    try {
      mkdirSync(join(tmp, folder), { recursive: true })
      mkdirSync(dirname(join(tmp, generatedPath)), { recursive: true })
      for (const f of readdirSync(join(ROOT, folder))) if (!statSync(join(ROOT, folder, f)).isDirectory()) copyFileSync(join(ROOT, folder, f), join(tmp, folder, f))
      copyFileSync(join(ROOT, generatedPath), join(tmp, generatedPath))
      // FIXTURE MOVED (legal lane, 2026-12-30, the earlier versions stay readable): the generator now also keeps the exact text of every
      // published version that is no longer current, in its own generated module, and refuses when one is missing — so the copy
      // carries that module too. CONTROL: the same copy without it is refused, naming the version whose text would be lost.
      const previousPath: string | null = typeof genScript.PREVIOUS_PATH === "string" ? genScript.PREVIOUS_PATH : null
      const rLost = previousPath ? genScript.generatePlatformLegalTexts(tmp, hash, folder) : null
      check("N18-N2 CONTROL (FIXTURE MOVED) without the earlier-texts module the generator refuses: a published version that is no longer current must stay readable",
        !previousPath || !has(previousPath) || (rLost?.ok === false && (rLost.errors ?? []).some((e: string) => /stay readable/.test(e))), rLost?.ok === false ? rLost.errors.slice(0, 2) : rLost)
      if (previousPath && has(previousPath)) copyFileSync(join(ROOT, previousPath), join(tmp, previousPath))
      const doc = readdirSync(join(tmp, folder)).find((f) => readFileSync(join(tmp, folder, f), "utf8").includes(`Document key: \`${CALLING}\``)) ?? ""
      const md = doc ? readFileSync(join(tmp, folder, doc), "utf8") : ""
      const r0 = genScript.generatePlatformLegalTexts(tmp, hash, folder)
      check("N18-N2 POSITIVE CONTROL the generator on an unedited copy reproduces the committed module byte for byte (and the earlier-texts module, where the generator keeps one)", r0?.ok === true && r0.source === raw(generatedPath) && (!previousPath || !has(previousPath) || r0.previousSource === raw(previousPath)), r0?.errors)
      writeFileSync(join(tmp, folder, doc), md.replace("<!-- PUBLIC TEXT END -->", "An added sentence that changes the published text.\n<!-- PUBLIC TEXT END -->"))
      const r1 = genScript.generatePlatformLegalTexts(tmp, hash, folder)
      check("N18-N2 NEGATIVE (red at base) the generator REFUSES a document whose public text changed while its Version: label did not (a published version is immutable)",
        r1?.ok === false && (r1.errors ?? []).some((e: string) => e.includes(CALLING) && /immutable/.test(e)), r1?.ok === false ? r1.errors : "the generator accepted the changed text under the published label")
      writeFileSync(join(tmp, folder, doc), md.replace("<!-- PUBLIC TEXT END -->", "An added sentence that changes the published text.\n<!-- PUBLIC TEXT END -->").replace(/^Version:\s*\S+/m, "Version: v2099-01-01-draft"))
      const r2 = genScript.generatePlatformLegalTexts(tmp, hash, folder)
      const prior = typeof genScript.readPublishedVersions === "function" ? genScript.readPublishedVersions(raw(generatedPath)) : []
      const after = r2?.ok && typeof genScript.readPublishedVersions === "function" ? genScript.readPublishedVersions(r2.source) : []
      check("N18-N2 POSITIVE the same change under a NEW label is accepted and APPENDED: every earlier entry kept unchanged, the new version added",
        r2?.ok === true && prior.length > 0 && prior.every((p: any) => after.some((a: any) => a.key === p.key && a.versionLabel === p.versionLabel && a.sha256 === p.sha256))
        && after.some((a: any) => a.key === CALLING && a.versionLabel === "v2099-01-01-draft") && after.length === prior.length + 1, { prior: prior.length, after: after.length })
    } finally { rmSync(tmp, { recursive: true, force: true }) }
  } else check("N18-N2 the generator could not be loaded", false, genScript.__err)

  if (cur && typeof tos.acceptCurrentTosAsCurrentUserAction === "function") {
    // N18-N3: the person last acknowledged an EARLIER version, so the current one is put to them; somebody else's receipt says the
    // CURRENT label was accepted with ANOTHER text — so the text changed under a published label, and nothing may be written.
    const mine = { email: PERSON.email, tos_version: `${CALLING}@v2026-11-01-draft#000000000000`, content_sha256: "0".repeat(64) }
    const foreign = { email: OTHER.email, tos_version: `${CALLING}@${cur.versionLabel}#${"f".repeat(12)}`, content_sha256: "f".repeat(64) }
    G.__Y9.user = PERSON
    G.__Y9.headers = { ...RUN_HEADERS }
    G.__Y9.mem = tosWorld([mine])
    const ctl = await quiet(() => tos.acceptCurrentTosAsCurrentUserAction())
    const ctlRows = T("platform_tos_acceptances").length
    check("N18-N3 POSITIVE CONTROL without the conflicting receipt, the same person's acceptance is recorded", ctl?.ok === true && ctlRows > 1, { ctl, ctlRows })
    G.__Y9.mem = tosWorld([mine, foreign])
    const before = JSON.stringify(T("platform_tos_acceptances"))
    const blocked = await quiet(() => tos.acceptCurrentTosAsCurrentUserAction())
    check("N18-N3 NEGATIVE (red at base) a receipt of ANOTHER text under the version served now blocks the acceptance — refused in plain English, no receipt and no evidence written",
      blocked?.ok === false && /no longer matches/.test(String(blocked?.error)) && JSON.stringify(T("platform_tos_acceptances")) === before && T("superadmin_audit_log").length === 0, { blocked, rows: T("platform_tos_acceptances").length, audit: T("superadmin_audit_log").length })

    // N18-N4: a repeat acceptance with another address and browser never rewrites the first receipt.
    G.__Y9.mem = tosWorld([])
    G.__Y9.headers = { "x-forwarded-for": "192.0.2.11", "user-agent": "first-browser/1.0" }
    const a1 = await quiet(() => tos.acceptCurrentTosAsCurrentUserAction())
    const first = T("platform_tos_acceptances").find((r) => r.email === PERSON.email && r.tos_version === "2026-07-01")
    const firstBytes = JSON.stringify(first)
    G.__Y9.headers = { "x-forwarded-for": "198.51.100.77", "user-agent": "second-browser/9.9" }
    const a2 = await quiet(() => tos.acceptCurrentTosAsCurrentUserAction())
    const a3 = await quiet(() => tos.acceptCurrentTosAsCurrentUserAction())
    const firstAfter = T("platform_tos_acceptances").find((r) => r.id === first?.id)
    const appended = T("platform_tos_acceptances").filter((r) => r.email === PERSON.email && r.id !== first?.id)
    // Read from the bytes captured BEFORE the repeat: the control asks what the first click wrote, not what is left of it.
    const firstAtWrite = firstBytes ? JSON.parse(firstBytes) : undefined
    check("N18-N4 POSITIVE CONTROL the first acceptance wrote its receipt with the first address and browser", a1?.ok === true && firstAtWrite?.user_agent === "first-browser/1.0" && firstAtWrite?.ip_address === "192.0.2.11", firstAtWrite)
    check("N18-N4 NEGATIVE (red at base) repeating the acceptance from another address and browser never rewrites the first receipt; anything recorded is its own new row",
      a2?.ok === true && a3?.ok === true && JSON.stringify(firstAfter) === firstBytes && appended.every((r) => r.user_agent === "second-browser/9.9"), { first: firstBytes, firstAfter, appended })
  }
  G.__Y9.user = null
  if (savedEnv.VERCEL_ENV !== undefined) process.env.VERCEL_ENV = savedEnv.VERCEL_ENV
  if (savedEnv.NODE_ENV !== undefined) (process.env as any).NODE_ENV = savedEnv.NODE_ENV

  // ════ G159-N23 ══════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("G159-N23 POSITIVE — Box A, Box B and marketing email, through the /p/[agentSlug] door, recorded for the tenant business")
  const cc = await load("lib/kernel/compliance/consent-component.ts")
  const prof = await load("app/actions/agent-public-profile.ts")
  const rcc = await load("lib/kernel/compliance/require-contact-consent.ts")
  const PLATFORM = String(cc.PLATFORM_CONTROLLER_NAME ?? "VIPAgents.ai")
  check("[load] the profile door, the consent component and the consent reader load from ROOT",
    typeof prof.captureProfileLead === "function" && typeof cc.consentSubmissionFor === "function" && typeof rcc.readPromotionalContactDecision === "function", { prof: prof.__err, cc: cc.__err, rcc: rcc.__err })
  const ticks = (boxes: string[]) => boxes.map((box, i) => ({ box, from: "unchecked", to: "checked", client_at_ms: TICK_AT + i * 1000, via: "pointer" }))
  const value = (m: { a?: boolean; sms?: boolean; voice?: boolean; email?: boolean }) => ({ serviceDelivery: false, serviceUpdates: m.a === true, marketing: { email: m.email === true, sms: m.sms === true, voice: m.voice === true, direct_mail: false } })
  const sub = (v: any, brand: string, door = "agent_profile", boxes: string[] = [], offered?: string[]) => cc.consentSubmissionFor?.(v, { door, brandName: brand, ticks: ticks(boxes), ...(offered ? { offered } : {}) })
  const profileLead = (consent: unknown, who: string) => drive(() => prof.captureProfileLead({ agentId: AG1, agentUserId: U_AG1, brokerageId: T1, fullName: `${who} Visitor`, email: `${who.toLowerCase()}.visitor@example.test`, phone: PHONE, message: "Is the house on Harbor Way still available?", consent }))
  const rowsFor = (cid: string | undefined) => T("contact_consent_events").filter((e) => !!cid && e.contact_id === cid)
  const givenMarketing = (cid: string | undefined) => rowsFor(cid).filter((e) => e.consented === true && ["marketing_sms", "marketing_voice", "marketing", "service_updates"].includes(String(e.evidence?.consent_box)))
  const decide = (cid: string | undefined, channel: "sms" | "voice" | "email", extra: Record<string, unknown> = {}) =>
    quiet(() => rcc.readPromotionalContactDecision(G.__Y9.mem, { brokerageId: G.__Y9.tenant ?? T1, contactId: cid ?? "", channel, promotional: true, phone: channel === "email" ? null : PHONE, ...extra }))
  const sha = typeof rcc.consentTextHash === "function" ? rcc.consentTextHash : () => null

  G.__Y9.mem = captureWorld(); G.__Y9.tenant = T1; G.__Y9.headers = { ...RUN_HEADERS }
  const p1 = await profileLead(sub(value({ a: true, sms: true, voice: true, email: true }), TENANT_BRAND, "agent_profile", ["box_a", "box_b", "marketing_email"]), "Pat")
  const pCid: string | undefined = (p1.r as any)?.contactId
  const rows = rowsFor(pCid)
  const byBox = (b: string, fam?: string) => rows.find((e) => e.evidence?.consent_box === b && (!fam || e.consent_type === fam || (e.channels ?? []).includes(fam === "email" ? "email" : "sms")))
  const boxB = rows.filter((e) => e.evidence?.consent_box === "marketing_sms" || e.evidence?.consent_box === "marketing_voice")
  const email = rows.find((e) => e.evidence?.consent_box === "marketing" && (e.channels ?? []).includes("email"))
  const boxA = rows.filter((e) => e.evidence?.consent_box === "service_updates")
  check("N23-P1 the door accepts the request and records separate rows: Box B's text and call rows, the marketing-email row and Box A",
    (p1.r as any)?.success === true && boxB.length === 2 && new Set(boxB.map((e) => e.id)).size === 2 && !!email && email.id !== boxB[0]?.id && boxA.length >= 1, { r: p1.r, threw: p1.threw, boxes: rows.map((e) => `${e.evidence?.consent_box}:${(e.channels ?? []).join("+")}:${e.consented}`) })
  const versionOk = (e: Row | undefined) => String(e?.consent_text_version ?? "").startsWith(`${cc.CONSENT_COMPONENT_VERSION}:agent_profile`)
  check(`N23-P2 every Box B row names the tenant business (${TENANT_BRAND}) as the one sender, carries the exact Box B words with their hash and version (${cc.CONSENT_COMPONENT_VERSION}), the STOP way out, and its purpose`,
    boxB.length === 2 && boxB.every((e) => String(e.consent_text).includes(TENANT_BRAND) && /AI-generated/.test(String(e.consent_text)) && /Reply STOP/.test(String(e.consent_text)) && !String(e.consent_text).includes(PLATFORM)
      && e.consent_text_hash === sha(e.consent_text) && versionOk(e) && e.evidence?.business_identity === TENANT_BRAND && e.evidence?.purpose === "marketing"), boxB.map((e) => ({ v: e.consent_text_version, b: e.evidence?.business_identity })))
  check("N23-P3 each Box B row stores the unchecked → checked event the page reported (box, from, to, how), the number it covers, the network address, the browser, the page and the capture time",
    boxB.every((e) => e.evidence?.consent_box_name === "box_b" && e.evidence?.tick_event?.from === "unchecked" && e.evidence?.tick_event?.to === "checked" && e.evidence?.tick_event?.via === "pointer"
      && String(Object.values(e.evidence ?? {}).find((x) => typeof x === "string" && x.replace(/\D/g, "").endsWith("3055550123")) ?? "") !== "" && e.evidence?.ip === RUN_HEADERS["x-forwarded-for"] && e.evidence?.user_agent === RUN_HEADERS["user-agent"] && !!e.captured_at),
    boxB.map((e) => e.evidence))
  check("N23-P4 the marketing-email row is its own choice: the business's name, its postal address and unsubscribe promise, and the recipient address",
    !!email && email.consented === true && /unsubscribe/.test(String(email.consent_text)) && /postal address/.test(String(email.consent_text)) && String(email.consent_text).includes(TENANT_BRAND) && email.evidence?.recipient_email === "pat.visitor@example.test" && email.evidence?.consent_box_name === "marketing_email", email)
  check("N23-P5 Box A is a SERVICE record (its purpose is the request), never marketing", boxA.length >= 1 && boxA.every((e) => e.evidence?.purpose === "service" && !(e.purposes ?? []).includes("market_updates")), boxA.map((e) => ({ p: e.purposes, ev: e.evidence?.purpose })))
  const dSms = await decide(pCid, "sms"), dAi = await decide(pCid, "voice", { artificialVoice: true })
  check("N23-P6 the one consent reader allows a marketing text and an AI-voice marketing call on THIS record (evidence: the consent record)",
    dSms?.allowed === true && dSms?.evidence === "consent_record" && dAi?.allowed === true && dAi?.evidence === "consent_record", { dSms, dAi })
  // The ledger's newest row naming a channel answers for it (answerConsentQuestion). Box A is written BEFORE Box B, so the reply
  // about the request is answered by Box B's broad grant — the order fix must not move the "not covered" answer onto service.
  const scopeP = await quiet(() => rcc.consentScopeFor(G.__Y9.mem, { brokerageId: T1, contactId: pCid ?? "" }))
  const qSvc = rcc.answerConsentQuestion(scopeP, { channel: "sms", purpose: "requested_information" })
  const qMkt = rcc.answerConsentQuestion(scopeP, { channel: "sms", purpose: "market_updates" })
  check("N23-P6 with both boxes ticked, the record answers YES to a text about the request AND to a market-update text (the newest row is Box B's, never Box A's \"not covered\")",
    qSvc.allowed === true && qMkt.allowed === true && boxB.some((e) => e.id === qMkt.consentEventId), { qSvc, qMkt })
  const contact = T("contacts").find((c) => c.id === pCid)
  if (contact) contact.sms_opt_out = true
  const dStop = await decide(pCid, "sms")
  check("N23-P7 a STOP withdraws: once the person opts out of texts, the marketing text is refused on the same record", dStop?.allowed === false && dStop?.basis === "channel_opt_out", dStop)

  section("G159-N23 NEGATIVES — another sender; a phone number alone; half of Box B; demo data; the platform's own form")
  for (const [label, s] of [
    [`a page that named another tenant (${OTHER_BRAND})`, sub(value({ a: true, sms: true, voice: true, email: true }), OTHER_BRAND, "agent_profile", ["box_a", "box_b", "marketing_email"])],
    [`the platform's own form (${PLATFORM}) posted to the tenant's door`, sub(value({ a: true, sms: true, voice: true, email: true }), PLATFORM, "platform_inquiry", ["box_a", "box_b"])],
  ] as Array<[string, unknown]>) {
    G.__Y9.mem = captureWorld()
    const r = await profileLead(s, "Sam")
    const cid: string | undefined = (r.r as any)?.contactId
    const d = await decide(cid, "sms")
    check(`N23-N1 NEGATIVE (red at base) ${label}: the request still reaches the business, but NO permission is recorded — no Box A, Box B or marketing-email row — and a marketing text is refused`,
      (r.r as any)?.success === true && givenMarketing(cid).length === 0 && d?.allowed === false, { r: r.r, threw: r.threw, given: givenMarketing(cid).map((e) => e.evidence?.consent_box), d: d?.basis })
  }
  G.__Y9.mem = captureWorld()
  const ph = await profileLead(sub(value({}), TENANT_BRAND), "Lee")
  const phCid: string | undefined = (ph.r as any)?.contactId
  const phSms = await decide(phCid, "sms"), phAi = await decide(phCid, "voice", { artificialVoice: true }), phVoice = await decide(phCid, "voice")
  check("N23-N2 NEGATIVE a phone number with no box ticked records no marketing permission, and the reader refuses the marketing text, the marketing call and the AI-voice call",
    (ph.r as any)?.success === true && givenMarketing(phCid).length === 0 && phSms?.allowed === false && phVoice?.allowed === false && phAi?.allowed === false, { given: givenMarketing(phCid).length, phSms: phSms?.basis, phVoice: phVoice?.basis, phAi: phAi?.basis })
  // PUBLISHED, not judged (a RISK the report carries): the legacy contacts.tcpa_consent flag a phone-only submission leaves behind.
  // The send gate never trusts it alone (lib/compliance/contact-channel-gate.ts reads the evidence too) — N23-N2 above is the proof.
  const phContact = T("contacts").find((c) => c.id === phCid)
  console.log(`  · observed: a phone-only submission leaves contacts.tcpa_consent = ${String(phContact?.tcpa_consent)} (legacy flag, text: "${String(phContact?.tcpa_consent_text ?? "").slice(0, 70)}…") — the reader above refuses every marketing text and call`)
  check("N23-N2 the optional phone left BLANK never blocks the request (email alone is enough)",
    (await (async () => { G.__Y9.mem = captureWorld(); const r = await drive(() => prof.captureProfileLead({ agentId: AG1, agentUserId: U_AG1, brokerageId: T1, fullName: "Kim Visitor", email: "kim.visitor@example.test", phone: "", consent: sub(value({}), TENANT_BRAND) })); return (r.r as any)?.success === true })()))
  G.__Y9.mem = captureWorld()
  const half = await profileLead(sub(value({ sms: true }), TENANT_BRAND, "agent_profile", ["box_b"]), "Hal")
  const halfCid: string | undefined = (half.r as any)?.contactId
  const halfSms = await decide(halfCid, "sms")
  check("N23-N3 NEGATIVE (absent at base: Box B does not exist there) a submission ticking texts without calls — a state the one Box B cannot produce — records neither, and the marketing text is refused",
    (half.r as any)?.success === true && !rowsFor(halfCid).some((e) => e.consented === true && /^marketing_(sms|voice)$/.test(String(e.evidence?.consent_box))) && halfSms?.allowed === false && cc.CONSENT_COMPONENT_VERSION !== "c15:2026-12-07",
    { boxes: rowsFor(halfCid).map((e) => `${e.evidence?.consent_box}:${e.consented}`), halfSms: halfSms?.basis })
  G.__Y9.mem = captureWorld()
  const onlyA = await profileLead(sub(value({ a: true }), TENANT_BRAND, "agent_profile", ["box_a"]), "Ana")
  const aCid: string | undefined = (onlyA.r as any)?.contactId
  const aScope = await quiet(() => rcc.consentScopeFor(G.__Y9.mem, { brokerageId: T1, contactId: aCid ?? "" }))
  const aSvc = rcc.answerConsentQuestion(aScope, { channel: "sms", purpose: "requested_information" }), aSms = await decide(aCid, "sms"), aAi = await decide(aCid, "voice", { artificialVoice: true })
  check("N23-N3b NEGATIVE Box A alone is a SERVICE permission: a text about the request is answered yes (POSITIVE CONTROL), while the marketing text and the AI-voice marketing call are refused",
    (onlyA.r as any)?.success === true && aSvc.allowed === true && aSms?.allowed === false && aAi?.allowed === false, { aSvc, aSms: aSms?.basis, aAi: aAi?.basis })

  // Demo: the showcase tenant's REAL seed plan (lib/platform/demo-tenant.ts), as the provisioning writes it — and nothing else.
  const demo = await load("lib/platform/demo-tenant.ts")
  if (typeof demo.buildDemoSeedPlan === "function") {
    const plan = demo.buildDemoSeedPlan(T_DEMO, AG_D, U_AG_D)
    const seeded = (plan.contacts ?? []) as Row[]
    G.__Y9.mem = captureWorld({
      brokerages: [{ id: T1, name: TENANT_BRAND, is_demo: false }, { id: T_DEMO, name: String(demo.DEMO_TENANT_NAME ?? "Demo Showcase Realty"), is_demo: true }],
      agents: [{ id: AG1, brokerage_id: T1, user_id: U_AG1, is_active: true, status: "active", created_at: "2026-01-01T00:00:00Z" }, { id: AG_D, brokerage_id: T_DEMO, user_id: U_AG_D, is_active: true, status: "active", created_at: "2026-01-01T00:00:00Z" }],
      users: [{ id: U_AG1, first_name: "Ann", last_name: "Agent", brokerage_id: T1, user_type: "agent" }, { id: U_AG_D, first_name: "Showcase", last_name: "Owner", brokerage_id: T_DEMO, user_type: "broker_owner" }],
      contacts: seeded.map((c) => ({ ...c })),
    })
    G.__Y9.tenant = T_DEMO
    const refusedAll: string[] = []
    for (const c of seeded) {
      const ds = await decide(String(c.id), "sms"), dv = await decide(String(c.id), "voice", { artificialVoice: true, phone: String(c.phone ?? "") })
      if (ds?.allowed !== false || dv?.allowed !== false) refusedAll.push(`${c.first_name}: sms ${ds?.basis} / ai voice ${dv?.basis}`)
    }
    check(`N23-N4 NEGATIVE the demo tenant's ${seeded.length} seeded contacts (phones on file, account membership only) are NOT evidenced: every marketing text and every AI-voice call is refused`,
      seeded.length > 0 && refusedAll.length === 0 && !(demo.DEMO_SEEDED_TABLES ?? []).includes("contact_consent_events") && !(demo.DEMO_SEEDED_TABLES ?? []).includes("privacy_acceptances"), refusedAll)
    // POSITIVE CONTROL in the SAME demo tenant: a person who ticks Box B on that tenant's own form IS evidenced — the refusals above
    // are about the seeded rows, not a reader that refuses everyone.
    const dLead = await drive(() => prof.captureProfileLead({ agentId: AG_D, agentUserId: U_AG_D, brokerageId: T_DEMO, fullName: "Real Visitor", email: "real.visitor@example.test", phone: PHONE, consent: sub(value({ sms: true, voice: true }), String(demo.DEMO_TENANT_NAME ?? "Demo Showcase Realty"), "agent_profile", ["box_b"]) }))
    const dOk = await decide((dLead.r as any)?.contactId, "sms")
    check("N23-N4 POSITIVE CONTROL in the same demo tenant, a person's own Box B through its form is evidenced", dOk?.allowed === true && dOk?.evidence === "consent_record", { dLead: dLead.r, threw: dLead.threw, dOk })
  } else check("N23-N4 the demo seed plan could not be loaded", false, demo.__err)
  G.__Y9.tenant = T1

  // The platform's own form: its choices name the platform and land on the platform prospect row — never a tenant's consent.
  const pg = await load("app/actions/superadmin/platform-growth.ts")
  const platformWorld = () => memSupabase({ platform_prospects: [], superadmin_audit_log: [], platform_settings: [], platform_contract_templates: [], public_door_decisions: [], rate_limit_events: [], self_heal_events: [], contacts: [], contact_consent_events: [] }, { uuidIds: true, stampCreatedAt: true })
  if (typeof pg.requestPlatformDemoAction === "function") {
    G.__Y9.mem = platformWorld(); G.__Y9.headers = { ...RUN_HEADERS, referer: "https://platform.example.test/demo" }
    const good = await drive(() => pg.requestPlatformDemoAction({ name: "Dana Prospect", email: "dana.prospect@example.test", phone: "(305) 555-0123", company: "Sample Co", roleInterest: "brokerage", consent: sub(value({ a: true, sms: true, voice: true }), PLATFORM, "platform_inquiry", ["box_a", "box_b"], ["sms", "voice"]) }))
    const pRow = T("platform_prospects").find((p) => p.email === "dana.prospect@example.test")
    const comm = pRow?.details?.communication_consent
    const pB = (comm?.choices ?? []).find((c: any) => c.box === "box_b")
    check(`N23-N5 POSITIVE the platform's demo form records Box A and Box B on the prospect row, naming ${PLATFORM} as the one sender, with the exact text, its hash and version, the tick, the recipient, the page, address and browser`,
      (good.r as any)?.ok === true && comm?.recorded === true && pB?.given === true && pB?.sender === PLATFORM && typeof pB?.text_sha256 === "string" && pB.text_sha256.length === 64
      && String(pB?.text_version ?? "").startsWith(`${cc.CONSENT_COMPONENT_VERSION}:platform_inquiry`) && pB?.tick_event?.to === "checked" && comm?.recipient_phone === "(305) 555-0123"
      && comm?.ip_address === RUN_HEADERS["x-forwarded-for"] && comm?.user_agent === RUN_HEADERS["user-agent"] && comm?.source_url === "https://platform.example.test/demo" && !String(pB?.text ?? "").includes(TENANT_BRAND), { r: good.r, threw: good.threw, comm })
    check("N23-N5 NEGATIVE the platform form's choices are never a tenant's consent: no contact and no consent row is written by it", T("contacts").length === 0 && T("contact_consent_events").length === 0)
    G.__Y9.mem = platformWorld()
    const cross = await drive(() => pg.requestPlatformDemoAction({ name: "Dana Prospect", email: "dana.cross@example.test", phone: "(305) 555-0123", company: "Sample Co", roleInterest: "brokerage", consent: sub(value({ a: true, sms: true, voice: true }), TENANT_BRAND, "agent_profile", ["box_a", "box_b"]) }))
    const xComm = T("platform_prospects").find((p) => p.email === "dana.cross@example.test")?.details?.communication_consent
    check("N23-N5 NEGATIVE a tenant's boxes posted to the platform's form record no permission for the platform (the refusal is recorded, never a grant)",
      (cross.r as any)?.ok === true && xComm?.recorded === false && !(xComm?.choices ?? []).some((c: any) => c.given === true), { r: cross.r, xComm })
  } else check("N23-N5 the platform demo door could not be loaded", false, pg.__err)

  // ════ G159-N24 (server render) ══════════════════════════════════════════════════════════════════════════════════════════
  section("G159-N24 (server render) — the two boxes as the person receives them: unchecked, labelled, one sender, the legal links")
  const cb = await load("app/components/forms/ConsentBoxes.tsx")
  const render = async (props: Record<string, unknown>): Promise<{ html: string; err: string | null }> => {
    try {
      const React = (await import("react")).default
      // A component file compiled with the classic JSX transform reads `React` from scope; give it one, so a tree is judged on
      // what it renders and never on how this runner compiles it ("React is not defined" is not a finding).
      ;(globalThis as any).React = React
      const { renderToStaticMarkup } = await import("react-dom/server")
      if (typeof cb.ConsentBoxes !== "function") return { html: "", err: `ConsentBoxes not exported (${cb.__err ?? "absent"})` }
      return { html: await quiet(() => renderToStaticMarkup(React.createElement(cb.ConsentBoxes, props))), err: null }
    } catch (e) { return { html: "", err: String((e as Error)?.message ?? e).slice(0, 300) } }
  }
  const tenantHtml = await render({ door: "agent_profile", brandName: TENANT_BRAND, value: cc.EMPTY_CONSENT_VALUE, onChange: () => {}, idPrefix: "profile-consent" })
  const platformHtml = await render({ door: "platform_inquiry", brandName: PLATFORM, value: cc.EMPTY_CONSENT_VALUE, onChange: () => {}, idPrefix: "demo-consent", offered: ["sms", "voice"] })
  const label = (html: string, box: string) => new RegExp(`<label[^>]*data-consent-box="${box}"[^>]*>([\\s\\S]*?)</label>`).exec(html)?.[1]?.replace(/<[^>]+>/g, "") ?? ""
  const input = (html: string, id: string) => new RegExp(`<input[^>]*id="${id}"[^>]*>`).exec(html)?.[0] ?? ""
  for (const [who, h, prefix, brand, notBrand] of [["tenant", tenantHtml, "profile-consent", TENANT_BRAND, PLATFORM], ["platform", platformHtml, "demo-consent", PLATFORM, TENANT_BRAND]] as Array<[string, { html: string; err: string | null }, string, string, string]>) {
    const a = label(h.html, "box_a"), b = label(h.html, "box_b")
    check(`N24-S1 (${who}) Box A and Box B are rendered as separate, labelled checkboxes, both UNCHECKED (absent at base: the two boxes do not exist there)`,
      !!input(h.html, `${prefix}-box-a`) && !!input(h.html, `${prefix}-box-b`) && /type="checkbox"/.test(input(h.html, `${prefix}-box-a`)) && !/checked=""/.test(h.html)
      && new RegExp(`for="${prefix}-box-a"`).test(h.html) && new RegExp(`for="${prefix}-box-b"`).test(h.html), h.err ?? h.html.slice(0, 300))
    check(`N24-S2 (${who}) ONE sender — ${brand} — names both boxes; the other business (${notBrand}) is named in neither box`,
      h.html.includes(`data-consent-sender="${brand}"`) && a.includes(brand) && b.includes(brand) && !a.includes(notBrand) && !b.includes(notBrand), { a: a.slice(0, 160), b: b.slice(0, 160) })
    check(`N24-S3 (${who}) Box A is about the request (no marketing); Box B is marketing calls and texts with the AI-voice disclosure, "not required", rates and STOP`,
      !/marketing|promotional/i.test(a) && /marketing and promotional calls and texts/.test(b) && /AI-generated/.test(b) && /not required/.test(b) && /rates may apply/.test(b) && /Reply STOP/.test(b), { a: a.slice(0, 200), b: b.slice(0, 300) })
    check(`N24-S4 (${who}) the Privacy Notice and the Terms are linked beside the boxes, and the words carry the consent rule label (moved 2026-12-30 from COUNSEL REVIEW REQUIRED)`,
      /data-privacy-notice-link="[a-z_]+"[^>]*>|<a href="[^"]*privacy[^"]*"[^>]*data-privacy-notice-link/.test(h.html) && /<a href="\/legal"[^>]*data-terms-link/.test(h.html) && h.html.includes(String(cc.CONSENT_RULE_LABEL ?? "\u0000no label export")), h.err)
    check(`N24-S5 (${who}) the phone note says a phone number is not a marketing sign-up`, /data-consent-wording="phone_field_note"/.test(h.html) && /does not sign you up for marketing calls or texts/.test(h.html))
    check(`N24-S6 (${who}) the retired business name appears nowhere in the rendered form`, h.html.length > 0 && retiredNamesIn(h.html).length === 0, retiredNamesIn(h.html))
  }
  check("N24-S7 POSITIVE CONTROL the sender check would fail on a render whose box named the other business", !label(tenantHtml.html.replace(new RegExp(TENANT_BRAND.replace(/[()]/g, "\\$&"), "g"), PLATFORM), "box_b").includes(TENANT_BRAND))
  // The product files this lane wrote or edited: no retired or tenant identity hardcoded in code or strings (comments excluded).
  const OWNED = ["app/components/forms/ConsentBoxes.tsx", "lib/kernel/compliance/consent-component.ts", "app/get-started/get-started-form.tsx", "app/demo/demo-request-form.tsx",
    "app/home-value/[agentSlug]/home-value-client.tsx", "app/components/public-site/SiteChatLauncher.tsx", "app/actions/public/tos-acceptance.ts", "lib/contact-pipeline/contact-capture.ts",
    "lib/legal/subscription-agreement.ts", "lib/legal/platform-legal-texts.generated.ts", "app/actions/superadmin/platform-growth.ts"].filter(has)
  const hard = OWNED.flatMap((f) => retiredNamesIn(stripComments(raw(f))).map((n) => `${f}: ${n}`))
  check(`N24-S8 none of the ${OWNED.length} product files this lane touched hardcodes a retired or tenant identity`, OWNED.length >= 8 && hard.length === 0, hard)
  const fccOneToOne = /one[- ]to[- ]one (consent|rule)/i
  check("N24-S9 the boxes never cite the vacated FCC one-to-one rule as operative (POSITIVE CONTROL: the finder sees it in a specimen)",
    fccOneToOne.test("under the FCC one-to-one consent rule") && !fccOneToOne.test(tenantHtml.html) && !fccOneToOne.test(platformHtml.html))

  console.log(`\n  · providers: ${G.__Y9.fetches} network attempts (every one refused), ${G.__Y9.events} kernel events, ${G.__Y9.welcomes} welcomes, ${G.__Y9.invites} portal invites — all counted stubs, nothing sent`)
  check("no network request was attempted by any door", G.__Y9.fetches === 0, G.__Y9.fetches)

  console.log(`\n${passed} passed, ${failed} failed`)
  if (failed) console.log("FAILED:\n  - " + fails.join("\n  - "))
  console.log(failed === 0 ? "WAVE159_Y9_PASS" : "WAVE159_Y9_FAIL")
  console.log(`BLIND SPOTS (published):
  · In memory, not the live database: the live (email, tos_version) unique index is MODELLED (memSupabase unique); m1408's append-only
    trigger is NOT APPLIED and is not exercised here — its BEFORE / AFTER readback runs only as the owner's packet.
  · memSupabase enforces no CHECK, no RLS and no column type; the consent rows' m889 array CHECKs are held by check-vocabulary-guard.
  · The browser's unchecked → checked event is what the page REPORTS (evidence, never proof); its clock is the browser's.
  · N24 here is the SERVER render (markup, labels, links, sender). Layout, contrast, target size, the chat bubble over Box B and the
    phone width are judged in a real browser by scripts/wave159-y9-render.ts (RENDERED evidence, not in the guard chain).
  · The marketing-email unsubscribe link and postal address are promised in the box's words; the sending door that adds them is
    another lane's proof (not driven here).
  · The demo negative reads the seed plan as written (lib/platform/demo-tenant.ts buildDemoSeedPlan); a demo row written by any other
    path is not covered.`)
  process.exit(failed === 0 ? 0 : 1)
}
main().catch((e) => { console.error(e); console.log(`\n${passed} passed, ${failed + 1} failed\nWAVE159_Y9_FAIL`); process.exit(1) })
