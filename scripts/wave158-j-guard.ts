#!/usr/bin/env tsx
/**
 * scripts/wave158-j-guard.ts — wave 158, lane 158J. FORMS, CONSUMER DATA TERMS, TCPA AND PRIVACY, DRIVEN.
 *
 * Owner (2026-12-03): "make sure all forms have proper legal terms for tcpa, collection of data, etc." Wave 157 open item #8: "no
 * outbound gate reads privacy_acceptances". The product's own functions run on the in-memory client:
 *   §A  THE INVENTORY — scripts/capture-surface-inventory.ts finds every capture surface in ROOT's source; a surface with no registry
 *       row fails, a stale row fails, a claimed notice link the source does not carry fails (positive control: a planted capture is
 *       found, a planted link-less claim is caught).
 *   §B  T43 — the C15 component's grants, recorded through the ONE consent writer, read back with the wording VERSION, its hash and
 *       the tenant's name; nothing pre-checked; an unticked box and a malformed submission write nothing; a service box never covers
 *       a campaign; a representation agreement never stands in for promotion.
 *   §C  T44 — the ONE TCPA gate (enforceTCPACompliance) reads the consent record AND the privacy acceptance: a revoked tcpa_consent
 *       stops BOTH a text and a call; opt_out_channels 'all' stops every channel (email through the decision); an AI-voice call needs
 *       a consent that names an artificial voice; a contact in another tenant is refused; the allowed log row carries the readback.
 *   §D  WORDING — every regulated draft is versioned data, `draft_requires_approval`, HELD until a recorded approval of that exact
 *       version and text; the voice pointer's version equals 158G's VOICE_CONSENT_WORDING; marketing_call_tcpa never satisfies the
 *       voice owner's consent.
 *   §E  T56 — tenant-level first-party identity only: no credential / another tenant / an anonymous signal resolves nobody; no
 *       Leadpipe, socket.io, express or behaviour tracker in the product.
 *   §F  contract forms come only from approved / licensed packet sources (no AI source kind; an unknown form is never a silent pass).
 *   §G  (second follow-up) the listing "Request More Information" door, driven: the listing's tenant, the one consent component,
 *       captureConsentedContact; a body naming another tenant changes nothing; no browser write remains.
 *   §H  (second follow-up) the recruiting follow-up consent (driven) and the platform funnel's HELD marketing box.
 *   §A also holds the second follow-up's rule: a closed surface is complete by what the SOURCE shows, and a fixture with its link or
 *       control removed reads INCOMPLETE.
 *
 * RED AT BASE: W158J_ROOT=<base tree> runs the same checks against the pre-wave tree.
 * BLIND SPOTS: printed at the end.
 */
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs"
import { join } from "node:path"
import { pathToFileURL } from "node:url"
import { registerHooks } from "node:module"
import { createHash, randomUUID } from "node:crypto"
import { stripComments } from "./strip-comments"
import { memSupabase, type MemClient, type Row } from "./in-memory-supabase"
// Type-only (erased at run time, so the base run still loads ROOT's modules): the shapes the checks below hold the store and the
// decision to.
import type { ConsentWordingEntry, ConsentWordingKind, ConsentWordingStatus } from "../lib/kernel/compliance/consent-component"
import type { PrivacyStanding, PromotionalContactDecision, PromotionalDecisionBasis } from "../lib/kernel/compliance/require-contact-consent"

const ROOT = process.env.W158J_ROOT || process.cwd()
let passed = 0, failed = 0
const fails: string[] = []
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; console.log(`  ✓ ${name}`) } else { failed++; fails.push(name); console.log(`  ✗ ${name}${detail !== undefined ? `\n      ${JSON.stringify(detail)?.slice(0, 600)}` : ""}`) }
}
const section = (s: string) => console.log(`\n═══ ${s} ═══`)
const raw = (f: string) => { const p = join(ROOT, f); return existsSync(p) ? readFileSync(p, "utf8") : "" }
const code = (f: string) => stripComments(raw(f))
const sha = (t: string) => createHash("sha256").update(t).digest("hex")

// dates come from the run (never a calendar fixture judged against the clock)
const DAY = 86_400_000
const NOW = Date.now()
const iso = (offsetDays: number) => new Date(NOW + offsetDays * DAY).toISOString()

const id = () => randomUUID()
const B1 = id(), B2 = id()
const C1 = id(), C2 = id(), C3 = id(), C4 = id(), C5 = id(), CX = id()
const BRAND = "Harbor Realty"
const PHONE = "+13055550123"

// ── seams (installed BEFORE any product module loads) ───────────────────────────────────────────────────────────────────────
const G = globalThis as any
G.__J = { mem: null as MemClient | null }
const BY_SPEC: Record<string, string> = {
  "server-only": "export {}",
  "next/cache": "export function revalidatePath(){}; export function revalidateTag(){}; export function unstable_noStore(){}; export function unstable_cache(f){ return f }",
  "next/headers": "export async function headers(){ return new Map() }; export async function cookies(){ return { get(){}, getAll(){ return [] }, set(){}, delete(){} } }",
  "@/lib/supabase/service": "export function createServiceClient(){ return globalThis.__J.mem }",
  "@/lib/supabase/server": "export async function createClient(){ return globalThis.__J.mem }; export async function createServerClient(){ return globalThis.__J.mem }",
  "@/lib/kernel/emit": "export const emitKernelEvent = async () => ({ inserted: true }); export const asWriteResult = () => ({ error: null })",
  // No provider is ever called: the contacts below carry a FRESH DNC verdict, so the live scrub branch is not reached — and if it
  // were, these refuse (fail closed), never pass.
  "@/lib/external/batchdata-mcp": "export const checkDncStatus = async () => ({ ok: false, dnc: null, error: 'seam' }); export const checkTcpaStatus = async () => ({ ok: false, tcpaLitigator: null, error: 'seam' })",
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
    return aliased ? { url: pathToFileURL(aliased).href, shortCircuit: true } : next(spec, ctx)
  },
})
const has = (p: string) => existsSync(join(ROOT, p))
const load = async (p: string): Promise<any> => { if (!has(p)) throw new Error(`${p} does not exist in ${ROOT}`); return import(pathToFileURL(join(ROOT, p)).href) }
// Depth-counted: concurrent quiet() calls (Promise.all) must not save each other's no-op and leave the console silenced for good
// (measured: the first draft of §E did exactly that and the guard exited with its verdict unprinted).
const REAL = { warn: console.warn, error: console.error, log: console.log }
let quietDepth = 0
// `T = any` (wave 158 integration): a module loaded by path is `any`, and without a default the type-checker infers `unknown`
// for whatever a call into it returns — every read of a result below was then a type error the runner (tsx) never reports.
const quiet = async <T = any>(fn: () => Promise<T>): Promise<T> => {
  if (process.env.W158J_DEBUG) return fn()
  if (quietDepth++ === 0) { console.warn = () => {}; console.error = () => {}; console.log = () => {} }
  try { return await fn() } finally { if (--quietDepth === 0) { console.warn = REAL.warn; console.error = REAL.error; console.log = REAL.log } }
}
async function drive<T>(fn: () => Promise<T>): Promise<{ r: T | undefined; threw: string | null }> {
  try { return { r: await quiet(fn), threw: null } } catch (e) { return { r: undefined, threw: (e as Error)?.message ?? String(e) } }
}

function contact(cid: string, brokerageId: string, extra: Row = {}): Row {
  return {
    id: cid, contact_id: id(), brokerage_id: brokerageId, first_name: "Pat", last_name: "Buyer", email: `${cid.slice(0, 6)}@example.test`, phone: PHONE,
    tcpa_consent: true, tcpa_consent_date: iso(-5), dnc_status: false, dnc_verified_at: iso(-1), sms_opt_out: false, phone_status: "valid",
    phone_validated_at: iso(-1), email_opt_out: false, opt_out_channels: [], ...extra,
  }
}
function seed(): MemClient {
  return memSupabase({
    brokerages: [{ id: B1, name: BRAND }, { id: B2, name: "Other Realty" }],
    contacts: [contact(C1, B1), contact(C2, B1), contact(C3, B1, { opt_out_channels: ["all"] }), contact(C4, B1), contact(C5, B1), contact(CX, B2)],
    contact_consent_events: [],
    privacy_acceptances: [],
    outbound_message_compliance_log: [],
    leads: [],
    platform_contract_templates: [],
  }, { uuidIds: true, stampCreatedAt: true })
}

async function main() {
  console.log(`wave158-j-guard — ROOT ${ROOT}`)

  // ═══ §A THE INVENTORY ════════════════════════════════════════════════════════════════════════════════════════════════════
  section("§A  THE CAPTURE-SURFACE INVENTORY — generated from source, every surface registered")
  const inv = await import(pathToFileURL(join(process.cwd(), "scripts/capture-surface-inventory.ts")).href)
  const r = inv.runInventory(ROOT)
  console.log(`  denominator ${r.denominator} files · ${r.found.length} capture files · ${r.rows.length} surfaces · ${r.rows.filter((x: any) => x.complete).length} complete · excluded ${r.excluded.length}`)
  check(`INVENTORY POSITIVE every capture file the finder sees has a registry row (${r.found.length} found, ${r.unregistered.length} unregistered)`, r.found.length > 30 && r.unregistered.length === 0, r.unregistered.slice(0, 8))
  check(`INVENTORY POSITIVE no stale registry file (${r.staleFiles.length})`, r.staleFiles.length === 0, r.staleFiles.slice(0, 8))
  check(`INVENTORY POSITIVE every claimed notice link / C15 component is in the source (${r.unverified.length} unverified)`, r.unverified.length === 0, r.unverified.slice(0, 8))
  // positive controls: the finder still recognises each signal, and a planted capture with no row is caught.
  const planted = inv.signalsFor("app/planted/page.tsx", `export default function P(){ return <form><input type="email" name="e" /></form> }`)
  const plantedDoor = inv.signalsFor("lib/planted.ts", `await captureConsentedContact(svc, input)`)
  const plantedTable = inv.signalsFor("lib/planted2.ts", `await svc.from("leads").insert({ email })`)
  const plantedComp = inv.signalsFor("app/planted3/x.tsx", `<ConsentBoxes door="web_form" brandName={b} value={v} onChange={s} />`)
  const tombstone = inv.signalsFor("lib/planted4.ts", `// captureConsentedContact(svc) used to be called here\nconst s = "persistContactConsent( is named in a sentence"`)
  const staff = inv.signalsFor("app/dashboard/x/page.tsx", `<input type="email" />`)
  check("INVENTORY POSITIVE CONTROL the finder recognises a public email input, a door call, a capture-table insert and the consent component", planted.includes("S4_public_input") && plantedDoor.includes("S1_door") && plantedTable.includes("S3_table") && plantedComp.includes("S2_component"), { planted, plantedDoor, plantedTable, plantedComp })
  check("INVENTORY NEGATIVE CONTROL a tombstone comment or a sentence naming a door is not a capture; a staff-area input is not a public form", tombstone.length === 0 && staff.length === 0, { tombstone, staff })
  // THE STAFF-ONLY COMPONENT DIRECTORY (wave 159 round QZ pass 7): S4 skips app/components/dashboard/ only while nothing outside the
  // staff routes renders it. A public page importing from it would show a staff input the finder no longer reads.
  {
    const dir: string | undefined = inv.STAFF_ONLY_COMPONENT_DIR
    const staffRoutes: string[] = inv.STAFF_ROUTE_PREFIXES ?? []
    const importsDir = (src: string) => !!dir && new RegExp(`(?:from|import\\()\\s*["'](?:@/|(?:\\.\\./)+)${dir.replace(/^app\//, "(?:app/)?").replace(/\//g, "\\/")}`).test(stripComments(src))
    const leaks: string[] = []
    const walkApp = (d: string) => { for (const n of existsSync(d) ? readdirSync(d) : []) { if (n === "node_modules" || n.startsWith(".")) continue; const p = join(d, n); if (statSync(p).isDirectory()) walkApp(p); else if (/\.(ts|tsx)$/.test(n)) { const rel = p.slice(ROOT.length + 1).replace(/\\/g, "/"); if (!staffRoutes.some((s) => rel.startsWith(s)) && !(dir && rel.startsWith(dir)) && importsDir(readFileSync(p, "utf8"))) leaks.push(rel) } } }
    walkApp(join(ROOT, "app"))
    check("INVENTORY POSITIVE CONTROL the staff-only import finder flags a public page importing a dashboard component (alias and relative) and passes a comment naming one",
      importsDir(`import X from "@/app/components/dashboard/listings/showings/confirmed-showings-list"`) && importsDir(`import X from "../../components/dashboard/a"`) && !importsDir(`// app/components/dashboard/listings/x.tsx:12`))
    check(`INVENTORY NEGATIVE (red before: the directory was not staff, so its email/phone fields read as a public form) — app/components/dashboard/ is staff-only and no public file imports it (${leaks.length})`,
      dir === "app/components/dashboard/" && staffRoutes.length > 0 && leaks.length === 0, leaks.slice(0, 8))
  }
  const judged = inv.judgeInventory(ROOT, [{ file: "app/planted/page.tsx", signals: ["S4_public_input"] }])
  check("INVENTORY NEGATIVE a planted capture with no registry row FAILS (is listed unregistered)", judged.unregistered.some((u: any) => u.file === "app/planted/page.tsx"))
  // (second follow-up: the staff sign-in now links the notice, so the liar claims a file that carries no link — the capture writer.)
  const liar = inv.judgeInventory(ROOT, [], [{ ...inv.CAPTURE_SURFACES.find((x: any) => x.key === "recruiting"), key: "liar", noticeFiles: ["lib/platform/prospect-capture.ts"] }])
  check("INVENTORY NEGATIVE a row claiming a notice link its file does not carry is caught (lib/platform/prospect-capture.ts has none)", liar.unverified.some((u: any) => u.key === "liar") && liar.rows.find((x: any) => x.key === "liar")?.complete === false)
  const keys = new Set(r.rows.map((x: any) => x.key))
  check("INVENTORY POSITIVE the Batch-1 surfaces are rows: 158E seller intake, 158G voice consent, 158A client authorization", ["seller_intake", "voice_clone_consent", "deal_mobility_authorization"].every((k) => keys.has(k)))
  const intake = r.rows.find((x: any) => x.key === "seller_intake")
  // THE RULE (was pinned to a waypoint — "NOT complete while held" could only pass while the screen lacked its link): the row states
  // the purpose and that answering is voluntary; it reads complete EXACTLY when the source shows the link and the reason beside each
  // question; and the legal notice_at_collection draft stays HELD whatever the product copy says.
  const intakeCard = code("app/components/home-value/ListingAppointmentCard.tsx")
  const intakeSeen = /["'`]\/privacy\/request#notice["'`]/.test(intakeCard) && /\{q\.why\}/.test(intakeCard)
  const ccA = await load("lib/kernel/compliance/consent-component.ts").catch(() => ({} as any))
  const nac = typeof ccA.consentWordingEntry === "function" ? ccA.consentWordingEntry("notice_at_collection") : null
  check("INVENTORY POSITIVE the seller intake row states the purpose and that answering is VOLUNTARY; it is complete only when the source shows the notice link and each question's reason, and notice_at_collection stays HELD",
    !!intake && /voluntary/i.test(intake.purpose) && intake.complete === intakeSeen && !!nac && ccA.consentWordingActivation(nac, [], sha).state === "held", { complete: intake?.complete, intakeSeen })

  // ── SECOND FOLLOW-UP — a closed surface is complete by what the SOURCE shows; a fixture with its link or control removed is NOT.
  const CLOSED = ["listing_info_request", "self_book", "showing_feedback", "account_login", "recruiting", "platform_prospect", "seller_intake"]
  const OWNER = ["newsletter", "esign_packets", "platform_prospect_sourcing", "portal"]
  const byKey = (k: string) => r.rows.find((x: any) => x.key === k)
  check(`INVENTORY POSITIVE the surfaces closed in code read complete from source (${CLOSED.map((k) => `${k}=${byKey(k)?.complete}`).join(", ")})`, CLOSED.every((k) => byKey(k)?.complete === true && (byKey(k)?.checks ?? []).length > 0), CLOSED.map((k) => ({ k, failed: byKey(k)?.failedChecks, missing: byKey(k)?.missing, gaps: byKey(k)?.gaps })))
  check("INVENTORY POSITIVE the owner-held rows stay INCOMPLETE, each with its one-sentence owner / counsel item", OWNER.every((k) => byKey(k)?.complete === false && (byKey(k)?.ownerHeld ?? []).length === 1 && /^Owner/.test(byKey(k)?.ownerHeld?.[0] ?? "")))
  if (typeof inv.sourceCheckHolds === "function") {
    const disk = (f: string) => raw(f)
    const withoutLink = (f: string) => disk(f).replace(/["'`]\/privacy\/request#notice["'`]/g, '"/somewhere-else"').replace(/PRIVACY_NOTICE_HREF/g, "OTHER_HREF")
    const withoutConsent = (f: string) => disk(f).replace(/<ConsentBoxes\b/g, "<div data-was-consent").replace(/getPlatformMarketingConsent\(\)/g, "noConsent()")
    const asTombstone = (f: string) => disk(f).replace(/<a href="\/privacy\/request#notice"[^>]*>/g, (m) => `{/* ${m} */}<a href="/x">`)
    const fixtures: Array<{ key: string; file: string; mutate: (f: string) => string; what: string }> = [
      { key: "showing_feedback", file: "app/showings/feedback/[token]/feedback-form.tsx", mutate: withoutLink, what: "notice link removed" },
      { key: "account_login", file: "app/login/page.tsx", mutate: withoutLink, what: "notice link removed" },
      { key: "self_book", file: "app/portal/[contactId]/properties/[propertyId]/PropertyDetailIntelligenceClient.tsx", mutate: asTombstone, what: "notice link left only inside a comment" },
      { key: "portal", file: "app/portal/[contactId]/search/ShareWithFamilyCard.tsx", mutate: withoutLink, what: "notice link removed" },
      { key: "listing_info_request", file: "app/listings/[listingId]/public-info-form.tsx", mutate: withoutConsent, what: "consent component removed" },
      { key: "listing_info_request", file: "app/listings/[listingId]/public-info-form.tsx", mutate: (f) => `import { createClient } from "@/lib/supabase/client"\n${disk(f)}`, what: "the browser client imported again" },
      { key: "recruiting", file: "app/recruiting/[brokerageSlug]/recruiting-client.tsx", mutate: withoutConsent, what: "consent component removed" },
      { key: "platform_prospect", file: "app/get-started/get-started-form.tsx", mutate: withoutConsent, what: "marketing box removed" },
      { key: "platform_prospect", file: "app/demo/demo-request-form.tsx", mutate: withoutLink, what: "notice link removed" },
      { key: "seller_intake", file: "app/components/home-value/ListingAppointmentCard.tsx", mutate: (f) => disk(f).replace(/\{q\.why\}/g, "{null}"), what: "the reason beside each question removed" },
    ]
    const results = fixtures.map((fx) => {
      const j = inv.judgeInventory(ROOT, [], inv.CAPTURE_SURFACES, (f: string) => (f === fx.file ? fx.mutate(f) : null))
      return { ...fx, complete: j.rows.find((x: any) => x.key === fx.key)?.complete }
    })
    check(`INVENTORY POSITIVE CONTROL (fixture) each closed surface reads INCOMPLETE when its link or consent control is removed (${results.map((x) => `${x.key}: ${x.what} → ${x.complete ? "complete" : "INCOMPLETE"}`).join("; ")})`,
      results.every((x) => x.complete === false), results.filter((x) => x.complete !== false).map((x) => `${x.key}/${x.what}`))
    const untouched = inv.judgeInventory(ROOT, [], inv.CAPTURE_SURFACES, () => null)
    check("INVENTORY POSITIVE CONTROL (fixture) the same judge with no file replaced keeps every closed surface complete (the fixture, not the judge, made them incomplete)", CLOSED.every((k) => untouched.rows.find((x: any) => x.key === k)?.complete === true))
  } else check("INVENTORY POSITIVE CONTROL (fixture) the inventory judges source checks", false, "sourceCheckHolds absent")
  const voice = r.rows.find((x: any) => x.key === "voice_clone_consent")
  check("INVENTORY POSITIVE the voice row says the owner's consent is never the contact's (and the reverse)", !!voice && /never the contact's consent/i.test(voice.consentControls))

  // ═══ §B T43 ══════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("§B  T43 — ONE component, purpose-scoped, never pre-checked, versioned, naming the tenant; the readback proves the version")
  const cc = await load("lib/kernel/compliance/consent-component.ts")
  const rcc = await load("lib/kernel/compliance/require-contact-consent.ts")
  check("T43 POSITIVE nothing is pre-checked: the component's starting value has every box unticked", cc.EMPTY_CONSENT_VALUE.serviceDelivery === false && Object.values(cc.EMPTY_CONSENT_VALUE.marketing).every((v) => v === false))
  const boxes = code("app/components/forms/ConsentBoxes.tsx")
  check("T43 NEGATIVE the component source has no defaultChecked / checked={true}", !/defaultChecked|checked=\{\s*true\s*\}/.test(boxes) && /checked=\{value\./.test(boxes))
  check("T43 POSITIVE the component links the privacy notice (every C15 form inherits the link)", /PRIVACY_NOTICE_HREF/.test(boxes) && cc.PRIVACY_NOTICE_HREF === "/privacy/request#notice")

  G.__J.mem = seed()
  const mem: MemClient = G.__J.mem
  const doors = ["qr_landing", "lead_magnet", "home_value"] as const
  const readbacks: any[] = []
  for (const [i, door] of doors.entries()) {
    const cid = [C1, C2, C4][i]
    const wording = cc.consentComponentWording({ door, brandName: BRAND })
    // wave 159 (lane Y9, c15:2026-12-09): Box B is ONE box — texts and calls tick together, so a ticked phone box is never texts-only.
    // Whether that structure applies is read off the wording (boxA), not pinned to a version string.
    const sub = cc.consentSubmissionFor({ serviceDelivery: true, marketing: { email: true, sms: true, voice: door !== "home_value" || wording.boxA !== null, direct_mail: false } }, { door, brandName: BRAND })
    const grants = cc.consentGrantsFor(sub, wording, { email: true, phone: true })
    for (const g of grants.filter((x: any) => x.given)) {
      await quiet(() => rcc.persistContactConsent({ brokerageId: B1, contactId: cid, consentText: g.text, consentSource: door, consented: true, channel: g.family, stampPartyColumns: false, client: mem,
        scope: { textVersion: g.textVersion, purposes: g.purposes, channels: g.channels, idempotencyKey: `${door}:${g.family}:${g.slot}` } }))
    }
    if (typeof rcc.readPromotionalContactDecision !== "function") { readbacks.push(null); continue }
    readbacks.push(await quiet(() => rcc.readPromotionalContactDecision(mem, { brokerageId: B1, contactId: cid, channel: "sms", purpose: "market_updates", promotional: true })))
  }
  const rows = mem.tables.contact_consent_events ?? []
  check(`T43 POSITIVE every ticked box wrote ONE scoped consent row with its version, hash, purposes and channels (${rows.length} rows)`, rows.length >= 9 && rows.every((x) => String(x.consent_text_version).startsWith(`${cc.CONSENT_COMPONENT_VERSION}:`) && typeof x.consent_text_hash === "string" && Array.isArray(x.purposes) && Array.isArray(x.channels)))
  check("T43 POSITIVE the stored wording names the tenant (the form owner's brand), never a placeholder", rows.length > 0 && rows.every((x) => String(x.consent_text).includes(BRAND) && !/\{brand\}|\{brokerageName\}/.test(String(x.consent_text))))
  for (const [i, door] of doors.entries()) {
    const d = readbacks[i]
    const row = d?.consentEventId ? rows.find((x) => x.id === d.consentEventId) : null
    check(`T43 POSITIVE readback (${door}): a promotional text is allowed on the consent record, and the decision names the row, its version ${cc.CONSENT_COMPONENT_VERSION}:${door} and its hash`,
      !!d && d.allowed === true && d.basis === "consent_record" && d.consentTextVersion === `${cc.CONSENT_COMPONENT_VERSION}:${door}` && !!row && d.consentTextHash === row.consent_text_hash && d.consentTextHash === sha(String(row.consent_text)), d)
  }
  // a service-delivery box only (no marketing box ticked) never covers a campaign. Wave 159 (159E1, owner ruling G159-14): the
  // service BOX that named texts is the c15:2026-11-01 one — receipts stored under it are read exactly as before, so this is
  // driven on that version; the c15:2026-12-07 notice records no text permission at all (checked just below).
  const C15_OLD = "c15:2026-11-01"
  const svcOnly = id()
  mem.tables.contacts.push(contact(svcOnly, B1))
  {
    const wording = cc.consentComponentWording({ door: "web_form", brandName: BRAND, version: C15_OLD })
    const sub = { ...cc.consentSubmissionFor({ serviceDelivery: true, marketing: { email: false, sms: false, voice: false, direct_mail: false } }, { door: "web_form", brandName: BRAND }), version: C15_OLD }
    for (const g of cc.consentGrantsFor(sub, wording, { email: true, phone: true }).filter((x: any) => x.given)) {
      await quiet(() => rcc.persistContactConsent({ brokerageId: B1, contactId: svcOnly, consentText: g.text, consentSource: "web_form", consented: true, channel: g.family, stampPartyColumns: false, client: mem, scope: { textVersion: g.textVersion, purposes: g.purposes, channels: g.channels, idempotencyKey: `svc:${g.family}` } }))
    }
  }
  const svcDecision: PromotionalContactDecision | null = typeof rcc.readPromotionalContactDecision === "function" ? await quiet(() => rcc.readPromotionalContactDecision(mem, { brokerageId: B1, contactId: svcOnly, channel: "sms", purpose: "market_updates", promotional: true })) : null
  const svcServicing = typeof rcc.readPromotionalContactDecision === "function" ? await quiet(() => rcc.readPromotionalContactDecision(mem, { brokerageId: B1, contactId: svcOnly, channel: "sms", purpose: "requested_information", promotional: false })) : null
  check("T43 NEGATIVE a service-delivery box (\"contact me about my request\") never covers a promotional text — purpose_not_covered", !!svcDecision && svcDecision.allowed === false && svcDecision.basis === "purpose_not_covered", svcDecision)
  check("T43 POSITIVE CONTROL the same service-only person may still be texted about their request (servicing is not refused)", !!svcServicing && svcServicing.allowed === true, svcServicing)
  // c15:2026-12-07: the service NOTICE records the reply about the request (email, a call back) — never a text, so a promotional
  // text to a notice-only person has no record behind it at all.
  const noticeOnly = id()
  mem.tables.contacts.push(contact(noticeOnly, B1))
  {
    const wording = cc.consentComponentWording({ door: "web_form", brandName: BRAND })
    const sub = cc.consentSubmissionFor(cc.EMPTY_CONSENT_VALUE, { door: "web_form", brandName: BRAND })
    for (const g of cc.consentGrantsFor(sub, wording, { email: true, phone: true }).filter((x: any) => x.given)) {
      await quiet(() => rcc.persistContactConsent({ brokerageId: B1, contactId: noticeOnly, consentText: g.text, consentSource: "web_form", consented: true, channel: g.family, stampPartyColumns: false, client: mem, scope: { textVersion: g.textVersion, purposes: g.purposes, channels: g.channels, idempotencyKey: `notice:${g.family}` } }))
    }
  }
  const noticeDecision: PromotionalContactDecision | null = typeof rcc.readPromotionalContactDecision === "function" ? await quiet(() => rcc.readPromotionalContactDecision(mem, { brokerageId: B1, contactId: noticeOnly, channel: "sms", purpose: "market_updates", promotional: true })) : null
  check("T43 NEGATIVE (c15:2026-12-07) the service notice is no permission for a promotional text — refused with no record behind it", !!noticeDecision && noticeDecision.allowed === false && noticeDecision.basis === "no_evidence", noticeDecision)
  // unticked boxes and malformed submissions write nothing
  {
    const before = rows.length
    // c15:2026-11-01 had a service BOX: left unticked, nothing is given (its receipts are read on that version's words).
    const wording = cc.consentComponentWording({ door: "lead_magnet", brandName: BRAND, version: C15_OLD })
    const sub = { ...cc.consentSubmissionFor(cc.EMPTY_CONSENT_VALUE, { door: "lead_magnet", brandName: BRAND }), version: C15_OLD, service_delivery: false }
    const given = cc.consentGrantsFor(sub, wording, { email: true, phone: true }).filter((x: any) => x.given)
    // c15:2026-12-07 has no service box — the notice records the request — and an untouched form gives NO marketing permission.
    const nowWording = cc.consentComponentWording({ door: "lead_magnet", brandName: BRAND })
    const nowGiven = cc.consentGrantsFor(cc.consentSubmissionFor(cc.EMPTY_CONSENT_VALUE, { door: "lead_magnet", brandName: BRAND }), nowWording, { email: true, phone: true }).filter((x: any) => x.given)
    check("T43 NEGATIVE (c15:2026-12-07) an untouched form gives no marketing grant and no text permission — only the notice's reply about the request",
      nowGiven.length > 0 && nowGiven.every((g: any) => g.slot === "service_delivery") && !nowGiven.some((g: any) => (g.channels ?? []).includes("sms")), nowGiven.map((g: any) => ({ slot: g.slot, ch: g.channels })))
    const malformed = cc.parseConsentSubmission({ c15: true, version: "c15:2026-11-01", door: "lead_magnet", service_delivery: "yes", marketing: {} })
    const forged = cc.parseConsentSubmission({ c15: true, version: "c15:1999-01-01", door: "lead_magnet", service_delivery: true, marketing: { sms: true }, offered: ["sms"] })
    check("T43 NEGATIVE an unticked form yields no given grant, and a malformed or wrong-version submission parses to nothing (no consent fabricated)", given.length === 0 && malformed === null && forged === null && (mem.tables.contact_consent_events ?? []).length === before)
    const valid = cc.parseConsentSubmission(cc.consentSubmissionFor({ serviceDelivery: true, marketing: { email: false, sms: true, voice: false, direct_mail: false } }, { door: "lead_magnet", brandName: BRAND }))
    check("T43 POSITIVE CONTROL a well-formed submission parses (the parser is not just refusing everything)", !!valid && valid.marketing.sms === true)
  }
  // a representation agreement never stands in for promotion
  const rep = await load("lib/kernel/compliance/active-representation.ts").catch((e) => ({ __err: String(e) }))
  check("T43 NEGATIVE a representation agreement covers servicing only — never a campaign, never an unstated purpose", typeof (rep as any).representationConsentCovers === "function" && (rep as any).representationConsentCovers("campaign") === false && (rep as any).representationConsentCovers(null) === false)
  check("T43 POSITIVE CONTROL the representation does cover a servicing purpose (the rule is not just 'never')", typeof (rep as any).representationConsentCovers === "function" && ["transaction", "deal_servicing", "showing", "transactional", "servicing"].some((p) => (rep as any).representationConsentCovers(p) === true))

  // ═══ §C T44 ══════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("§C  T44 — the ONE TCPA gate reads the consent record AND the privacy acceptance; a revocation stops texts and calls")
  const gate = await load("lib/communication/tcpa-gate.ts")
  const notConsentBlocked = (res: any) => !!res && (res.allowed === true || res.blockReason === "quiet_hours")
  // C1 holds C15 sms + voice marketing consent (qr_landing). Positive control first: nothing revoked → not blocked by consent.
  const smsOk = await drive(() => gate.enforceTCPACompliance({ channel: "sms", phone: PHONE, contactId: C1, brokerageId: B1, channelPurpose: "campaign" }))
  const callOk = await drive(() => gate.enforceTCPACompliance({ channel: "call", phone: PHONE, contactId: C1, brokerageId: B1, channelPurpose: "campaign", artificialVoice: true }))
  check("T44 POSITIVE CONTROL a consented contact's promotional text and AI call are NOT blocked by consent (allowed, or held only by quiet hours — the clock's call)", notConsentBlocked(smsOk.r) && notConsentBlocked(callOk.r), { sms: smsOk, call: callOk })
  const allowedLog = (mem.tables.outbound_message_compliance_log ?? []).find((x) => x.contact_id === C1 && x.decision === "allowed")
  check("T43 POSITIVE the ALLOWED compliance-log row carries the readback: consent row, wording version, hash and the privacy standing (skipped only when quiet hours held both sends)",
    smsOk.r && (smsOk.r as any).blockReason === "quiet_hours" && callOk.r && (callOk.r as any).blockReason === "quiet_hours"
      ? true
      : !!allowedLog && String(allowedLog.details?.consent_decision?.consent_text_version) === `${cc.CONSENT_COMPONENT_VERSION}:qr_landing` && !!allowedLog.details?.consent_decision?.consent_event_id && allowedLog.details?.consent_decision?.privacy?.state === "none", allowedLog?.details)
  // revoke tcpa_consent on privacy_acceptances
  const consentRow = { id: id(), contact_id: C1, user_id: null, brokerage_id: B1, policy_type: "tcpa_consent", policy_version: "notice-v1", evidence_kind: "consented", notice_template_id: id(), revokes_acceptance_id: null, content_sha256: sha("n"), accepted_at: iso(-3) }
  mem.tables.privacy_acceptances.push(consentRow)
  const stillOk = await drive(() => gate.enforceTCPACompliance({ channel: "sms", phone: PHONE, contactId: C1, brokerageId: B1 }))
  check("T44 POSITIVE CONTROL a standing privacy tcpa_consent does not block (the reader is not refusing everything)", notConsentBlocked(stillOk.r), stillOk)
  mem.tables.privacy_acceptances.push({ ...consentRow, id: id(), evidence_kind: "revoked", revokes_acceptance_id: consentRow.id, accepted_at: iso(-1) })
  const smsRev = await drive(() => gate.enforceTCPACompliance({ channel: "sms", phone: PHONE, contactId: C1, brokerageId: B1 }))
  const callRev = await drive(() => gate.enforceTCPACompliance({ channel: "call", phone: PHONE, contactId: C1, brokerageId: B1 }))
  check("T44 NEGATIVE a REVOKED privacy tcpa_consent stops the automated TEXT (any purpose, not only campaigns)", (smsRev.r as any)?.allowed === false && (smsRev.r as any)?.blockReason === "opted_out", smsRev)
  check("T44 NEGATIVE the same revocation stops the automated CALL — across channels at once", (callRev.r as any)?.allowed === false && (callRev.r as any)?.blockReason === "opted_out", callRev)
  const revLog = (mem.tables.outbound_message_compliance_log ?? []).filter((x) => x.contact_id === C1 && x.decision === "blocked").at(-1)
  check("T44 POSITIVE the refusal is logged with its basis (privacy_consent_revoked)", revLog?.details?.reason === "privacy_consent_revoked", revLog?.details)
  const smsTxn = await drive(() => gate.enforceTCPACompliance({ channel: "sms", phone: PHONE, contactId: C1, brokerageId: B1, transactional: true }))
  check("T44 POSITIVE CONTROL a TRANSACTIONAL notice keeps its own contract (the revocation half judges automated non-transactional contact)", notConsentBlocked(smsTxn.r), smsTxn)
  // opt_out_channels 'all' (C3) — no consent rows needed: every channel refused
  const allSms = await drive(() => gate.enforceTCPACompliance({ channel: "sms", phone: PHONE, contactId: C3, brokerageId: B1 }))
  check("T44 NEGATIVE opt_out_channels ['all'] stops the text through the gate", (allSms.r as any)?.allowed === false && (allSms.r as any)?.blockReason === "opted_out", allSms)
  const allEmail = typeof rcc.readPromotionalContactDecision === "function" ? await quiet(() => rcc.readPromotionalContactDecision(mem, { brokerageId: B1, contactId: C3, channel: "email", promotional: false })) : null
  const okEmail = typeof rcc.readPromotionalContactDecision === "function" ? await quiet(() => rcc.readPromotionalContactDecision(mem, { brokerageId: B1, contactId: C2, channel: "email", promotional: false })) : null
  check("T44 NEGATIVE the global opt-out stops EMAIL too (the campaign-email door asks the same decision)", !!allEmail && allEmail.allowed === false && allEmail.basis === "all_channels_opted_out", allEmail)
  check("T44 POSITIVE CONTROL a contact with no opt-out may be emailed (the decision is not refusing email wholesale)", !!okEmail && okEmail.allowed === true, okEmail)
  const dispatch = code("lib/providers/dispatch.ts")
  check("T44 POSITIVE the campaign-email door asks the decision before it sends", /readPromotionalContactDecision\([^)]*channel:\s*["']email["']/s.test(dispatch) && /consent_purpose_gate/.test(dispatch))
  // AI voice: C4 consented to sms marketing + service (no voice marketing box) → governing voice row is the service box, which names no artificial voice
  // wave 159 (lane Y9, c15:2026-12-09): Box B is ONE box for marketing texts AND calls and it NAMES the AI-generated voice, so a person
  // who ticked it (C4 above) HAS consented to one — correctly. The "voice consent that does not name an artificial voice" person under
  // the two-box structure is one who ticked Box A only (a service record, which never covers an artificial voice), so C5 is that person.
  const twoBoxVoice = cc.consentComponentWording({ door: "qr_landing", brandName: BRAND }).boxA !== null
  let voiceContact = C4
  if (twoBoxVoice) {
    voiceContact = C5
    const wA = cc.consentComponentWording({ door: "qr_landing", brandName: BRAND })
    const subA = cc.consentSubmissionFor({ ...cc.EMPTY_CONSENT_VALUE, serviceUpdates: true }, { door: "qr_landing", brandName: BRAND })
    for (const g of cc.consentGrantsFor(subA, wA, { email: true, phone: true }).filter((x: any) => x.given)) {
      await quiet(() => rcc.persistContactConsent({ brokerageId: B1, contactId: C5, consentText: g.text, consentSource: "qr_landing", consented: true, channel: g.family, stampPartyColumns: false, client: mem,
        scope: { textVersion: g.textVersion, purposes: g.purposes, channels: g.channels, idempotencyKey: `c5:${g.family}:${g.slot}` } }))
    }
  }
  const aiNo = await drive(() => gate.enforceTCPACompliance({ channel: "call", phone: PHONE, contactId: voiceContact, brokerageId: B1, artificialVoice: true }))
  const humanCall = await drive(() => gate.enforceTCPACompliance({ channel: "call", phone: PHONE, contactId: voiceContact, brokerageId: B1 }))
  check("T44 NEGATIVE an AI / cloned-voice call is refused when the person's voice consent does not name an artificial voice", (aiNo.r as any)?.allowed === false && (aiNo.r as any)?.blockReason === "no_consent", aiNo)
  check("T44 POSITIVE CONTROL the same person may be called by a person (the refusal is about the artificial voice, not the call)", notConsentBlocked(humanCall.r), humanCall)
  check("T44 POSITIVE the AI outbound call stack declares its calls artificial-voice at the gate", /artificialVoice:\s*true/.test(code("lib/voice/outbound-call-gates.ts")))
  // another tenant's contact. FIXTURE (wave 159, 159E1, G159-14): since the legacy tcpa_consent flag authorizes nothing by itself,
  // the owning tenant's positive control needs what any real send needs — a consent record for that contact in its own tenant.
  mem.tables.contact_consent_events.push({ id: id(), brokerage_id: B2, contact_id: CX, consent_type: "tcpa", consented: true, consent_text: `I agree to texts and calls from Other Realty.`, consent_source: "wave158-j fixture", created_at: iso(-5) })
  const xt = await drive(() => gate.enforceTCPACompliance({ channel: "sms", phone: PHONE, contactId: CX, brokerageId: B1 }))
  const own = await drive(() => gate.enforceTCPACompliance({ channel: "sms", phone: PHONE, contactId: CX, brokerageId: B2 }))
  check("T44 NEGATIVE a send naming ANOTHER tenant's contact is refused (one tenant never rides another's consent)", (xt.r as any)?.allowed === false && /another brokerage/i.test(String((xt.r as any)?.message)), xt)
  check("T44 POSITIVE CONTROL the owning tenant's send of that contact is judged normally", (own.r as any)?.allowed === true || ["quiet_hours"].includes((own.r as any)?.blockReason), own)
  // the pure decision, one fact at a time (the gate above drives it end to end)
  if (typeof rcc.decidePromotionalContact === "function") {
    const emptyScope = { rows: [], optedOut: [], scopeReadable: true }
    const revoked: PrivacyStanding = { state: "revoked", consentId: "p1", revokedAt: null }
    const none: PrivacyStanding = { state: "none" }
    const basisOf = (privacy: PrivacyStanding, channel: string): PromotionalDecisionBasis => rcc.decidePromotionalContact({ channel, promotional: false, scope: emptyScope, privacy }).basis
    check("T44 NEGATIVE (pure) a privacy revocation refuses sms and voice; email is judged on its own record", basisOf(revoked, "sms") === "privacy_consent_revoked" && basisOf(revoked, "voice") === "privacy_consent_revoked" && basisOf(revoked, "email") !== "privacy_consent_revoked")
    check("T44 POSITIVE CONTROL (pure) with nothing revoked, a non-promotional send is allowed", basisOf(none, "sms") === "not_promotional")
  } else check("T44 NEGATIVE (pure) the decision exists", false, "decidePromotionalContact absent")
  // unreadable privacy store → refuse
  G.__J.mem = memSupabase({ ...mem.tables, privacy_acceptances: [] }, { refuse: { privacy_acceptances: "permission denied for table privacy_acceptances" }, uuidIds: true })
  const unread = await drive(() => gate.enforceTCPACompliance({ channel: "sms", phone: PHONE, contactId: C2, brokerageId: B1 }))
  check("T44 NEGATIVE an UNREADABLE privacy store refuses the send (fail closed — nobody checked never reads as checked and fine)", (unread.r as any)?.allowed === false && (unread.r as any)?.blockReason === "other", unread)
  G.__J.mem = mem

  // ═══ §D WORDING ══════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("§D  REGULATED WORDING — versioned data, HELD until a recorded approval of THAT exact version and text")
  const store: ConsentWordingEntry[] = cc.CONSENT_WORDING_STORE ?? []
  const statuses: readonly ConsentWordingStatus[] = cc.CONSENT_WORDING_STATUSES ?? []
  check("WORDING POSITIVE every stored wording has a key, a version and one of the four statuses", store.length > 0 && store.every((e) => !!e.key && !!e.version && statuses.includes(e.status)))
  const kinds158: ConsentWordingKind[] = store.map((e) => e.consentKind)
  check("WORDING POSITIVE the AI-voice disclosure and the TCPA consent are DIFFERENT entries (an AI call has its own wording, not the marketing box)", kinds158.length > 0 && store.some((e) => e.key === "ai_voice_call_disclosure") && store.find((e) => e.key === "ai_voice_call_disclosure")?.key !== store.find((e) => e.consentKind === "marketing_call_tcpa")?.key)
  const rendered = typeof cc.renderConsentWording === "function" && store[1] ? cc.renderConsentWording(store.find((e) => e.key === "tcpa_express_written_consent"), BRAND) : null
  check("WORDING POSITIVE a rendered draft names the tenant and leaves no placeholder", typeof rendered === "string" && rendered.includes(BRAND) && !rendered.includes("{brand}"))
  const collects = cc.CONSENT_DOOR_COLLECTS ?? {}
  check("WORDING POSITIVE every C15 door states what it collects (the notice-at-collection list per door)", Object.keys(cc.CONSENT_DOOR_SERVICE).every((d) => Array.isArray(collects[d]) && collects[d].length > 0))
  const drafts = store.filter((e) => e.status === "draft_requires_approval")
  const wanted = ["tcpa_express_written_consent", "tcpa_express_written_consent_fl", "email_marketing_opt_in", "notice_at_collection", "ai_voice_call_disclosure"]
  check(`WORDING POSITIVE the regulated drafts exist as versioned data with status draft_requires_approval (${drafts.map((d) => `${d.key}@${d.version}`).join(", ") || "none"})`, wanted.every((k) => drafts.some((d) => d.key === k && /\.draft$/.test(d.version))))
  check("WORDING POSITIVE every draft carries its evidence and counsel's open questions, a jurisdiction and a locale, and names the tenant by placeholder", drafts.length > 0 && drafts.every((d) => d.evidence?.length > 0 && d.counselQuestions?.length > 0 && d.locale === "en-US" && /^US/.test(d.jurisdiction) && String(d.template).includes("{brand}")))
  const pewc = store.find((e) => e.key === "tcpa_express_written_consent")
  // A wording's text may be absent (`template: string | null`). An absent text is read as EMPTY, so every wording test below
  // fails on it — the regexes used to be handed `null`, which a regex reads as the word "null" (wave 158 integration).
  const pewcText = pewc?.template ?? ""
  check("WORDING POSITIVE the TCPA draft is separate from servicing, says consent is not a condition of purchase, names an artificial / AI voice, and states STOP", !!pewc && /not (required to agree as )?a condition of (buying|purchas)/i.test(pewcText) && /artificial or prerecorded voice/i.test(pewcText) && /STOP/.test(pewcText) && !pewc.purposes.includes("requested_information"))
  check("WORDING NEGATIVE no draft is held as live: each reads HELD with no approval", drafts.length > 0 && drafts.every((d) => cc.consentWordingActivation(d, [], sha).state === "held"))
  if (pewc) {
    const exact = { name: pewc.key, version_label: pewc.version, content_sha256: sha(pewcText), approval_status: "approved", is_active: true, approved_by: id(), approved_at: iso(-1) }
    check("WORDING POSITIVE CONTROL an approval of the EXACT version and text activates it", cc.consentWordingActivation(pewc, [exact], sha).state === "active")
    check("WORDING NEGATIVE an approval of another version, of other text, without an approver, or inactive, does NOT activate it", [
      { ...exact, version_label: "tcpa-pewc-1999.draft" }, { ...exact, content_sha256: sha(pewcText + " ") }, { ...exact, approved_by: null }, { ...exact, is_active: false }, { ...exact, approval_status: "pending" },
    ].every((row) => cc.consentWordingActivation(pewc, [row], sha).state === "held"))
    mem.tables.platform_contract_templates = [{ ...exact, contract_type: "consent_wording" }]
    const live = typeof rcc.resolveConsentWordingActivation === "function" ? await quiet(() => rcc.resolveConsentWordingActivation(mem, pewc.key)) : null
    mem.tables.platform_contract_templates = [{ ...exact, contract_type: "privacy_notice" }]
    const wrongType = typeof rcc.resolveConsentWordingActivation === "function" ? await quiet(() => rcc.resolveConsentWordingActivation(mem, pewc.key)) : null
    check("WORDING POSITIVE the server reader activates on the recorded approval row (contract_type consent_wording) and HOLDS on any other row", live?.state === "active" && wrongType?.state === "held", { live, wrongType })
  } else check("WORDING POSITIVE CONTROL an exact approval activates", false, "no tcpa_express_written_consent entry")
  const approvalMigrationPath = "supabase/migrations/m1291-a-consent-wording-version-is-approved-as-a-template-row-before-it-goes-live.sql"
  const approvalMigration = code(approvalMigrationPath)
  // THE RULE, not a waypoint: the header's first line states exactly ONE status — applied live (with its date) or not yet applied —
  // and the file never claims both. The integrator owns the header; this guard only holds it to one honest status.
  const APPLIED_HEADER = /^-- APPLIED LIVE \d{4}-\d{2}-\d{2}/
  const PENDING_HEADER = /^-- WRITTEN, NOT APPLIED/
  const oneStatus = (text: string): boolean => {
    const first = text.split("\n")[0] ?? ""
    const applied = APPLIED_HEADER.test(first), pending = PENDING_HEADER.test(first)
    const both = /^-- APPLIED LIVE \d{4}-\d{2}-\d{2}/m.test(text) && /^-- WRITTEN, NOT APPLIED/m.test(text)
    return applied !== pending && !both
  }
  check("WORDING POSITIVE the approval row's vocabulary is a migration in this lane's range (it admits 'consent_wording') whose header states one status", /'consent_wording'/.test(approvalMigration) && oneStatus(raw(approvalMigrationPath)))
  check("WORDING POSITIVE CONTROL the one-status rule accepts an applied header and a pending header, and refuses none, both, or a status off the first line",
    oneStatus("-- APPLIED LIVE 2026-12-03 via the integrator\nselect 1;") && oneStatus("-- WRITTEN, NOT APPLIED (lane)\nselect 1;") &&
    !oneStatus("-- a migration\nselect 1;") && !oneStatus("-- APPLIED LIVE 2026-12-03\n-- WRITTEN, NOT APPLIED\nselect 1;") && !oneStatus("select 1;\n-- APPLIED LIVE 2026-12-03"))
  const voicePtr = store.find((e) => e.key === "voice_clone_owner_consent")
  const contractVersion = /version:\s*"(voice-consent-[^"]+)"/.exec(raw("lib/did/contract.ts"))?.[1] ?? null
  check(`WORDING POSITIVE the voice-owner pointer's version equals 158G's VOICE_CONSENT_WORDING (${contractVersion})`, !!voicePtr && !!contractVersion && voicePtr.version === contractVersion && voicePtr.template === null)
  const didc = await load("lib/did/contract.ts").catch((e) => ({ __err: String(e) }))
  // The predicate these two lines asked (lib/did/contract.ts consentKindSatisfies) is retired — no product path called it. What
  // is held instead is what the forms READ: each stored wording key resolves to exactly one entry of exactly one kind, so the
  // marketing-call wording can never be handed out as the voice owner's, or the reverse.
  const kindOf = (k: string) => (typeof cc.consentWordingEntry === "function" ? cc.consentWordingEntry(k)?.consentKind ?? null : null)
  const keysOf = (kind: string) => store.filter((e) => e.consentKind === kind).map((e) => e.key)
  const oneEntryPerKey = store.length > 0 && new Set(store.map((e) => e.key)).size === store.length
  const vocabulary: string[] = Array.isArray((didc as any).CONSENT_KINDS) ? [...(didc as any).CONSENT_KINDS, "client_authorization"] : []
  check("WORDING NEGATIVE no marketing-call wording key is a voice-owner wording key (and the reverse): one entry per key, one kind per entry, every kind in the vocabulary",
    oneEntryPerKey && keysOf("marketing_call_tcpa").length > 0 && keysOf("voice_clone_owner").length > 0 &&
    keysOf("marketing_call_tcpa").every((k) => kindOf(k) === "marketing_call_tcpa") && keysOf("voice_clone_owner").every((k) => kindOf(k) === "voice_clone_owner") &&
    vocabulary.length === 5 && store.every((e) => vocabulary.includes(e.consentKind)), { tcpa: keysOf("marketing_call_tcpa"), owner: keysOf("voice_clone_owner"), vocabulary })
  check("WORDING POSITIVE CONTROL the lookup the forms use names the kind: the voice owner's pointer is voice_clone_owner, the marketing-call consent is marketing_call_tcpa",
    kindOf("voice_clone_owner_consent") === "voice_clone_owner" && kindOf("tcpa_express_written_consent") === "marketing_call_tcpa" && kindOf("no_such_wording_key") === null)
  const page = code("app/privacy/request/page.tsx")
  check("WORDING POSITIVE the page every form links shows the approved notice or its PENDING state, and each wording's held / live state", /id="notice"/.test(page) && /resolveActivePrivacyNotice/.test(page) && /resolveConsentWordingActivation/.test(page) && /CONSENT_WORDING_HELD_LABEL/.test(page))

  // ═══ §E T56 ══════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("§E  T56 — tenant-level, first-party telemetry only; no anonymous-to-named resolution; no tracker, no Leadpipe")
  const vir = await load("lib/lead-intelligence/visitor-identity-resolver.ts").catch((e) => ({ __err: String(e) }))
  const resolve = (vir as any).resolveFirstPartyIdentity
  check("T56 POSITIVE the one first-party resolver exists", typeof resolve === "function", (vir as any).__err)
  if (typeof resolve === "function") {
    const email = mem.tables.contacts.find((x) => x.id === C2)!.email
    const ok = await quiet(() => resolve(mem, { brokerageId: B1, credential: { kind: "form_entry", email, phone: null } }))
    const other = await quiet(() => resolve(mem, { brokerageId: B2, credential: { kind: "form_entry", email, phone: null } }))
    const noTenant = await quiet(() => resolve(mem, { brokerageId: null, credential: { kind: "form_entry", email, phone: null } }))
    const anon = await Promise.all(["ip_address", "cookie", "device_fingerprint", "third_party_graph"].map((k) => quiet(() => resolve(mem, { brokerageId: B1, credential: { kind: k, value: "203.0.113.9" } }))))
    const noConsent = await quiet(() => resolve(mem, { brokerageId: B1, credential: { kind: "consented_email", email, consentEventId: null } }))
    const opted = await quiet(() => resolve(mem, { brokerageId: B1, credential: { kind: "form_entry", email: mem.tables.contacts.find((x) => x.id === C3)!.email, phone: null } }))
    check("T56 POSITIVE CONTROL an email the person typed into this tenant's form resolves to this tenant's contact", ok?.ok === true && ok.subject?.id === C2, ok)
    check("T56 NEGATIVE the same email in ANOTHER tenant resolves nobody; no tenant resolves nobody", other?.ok === false && noTenant?.ok === false, { other, noTenant })
    check("T56 NEGATIVE an IP, cookie, device fingerprint or third-party graph is not a credential — an anonymous visitor stays anonymous", anon.every((a: any) => a?.ok === false && a.identityKind === "anonymous_session"), anon)
    check("T56 NEGATIVE an email with no consent record is not a credential; a person with a global opt-out is never linked", noConsent?.ok === false && opted?.ok === false, { noConsent, opted })
  }
  // ── THE TELEMETRY HALF (follow-up): the survivor is the tenant's tracking pixel (app/api/track/pixel/route.ts → website_visitors)
  //    read back as tenant-level aggregate traffic by lib/kernel/site-traffic-insights.ts; the widget tracker
  //    (lib/lead-intelligence/track-behavior.ts → behavioral_signals / site_activity) is the second visit writer. Driven here.
  {
    const SITE_A = "https://harbor.example", SITE_B = "https://other.example"
    const U_A = id(), U_B = id()
    const tm = memSupabase({
      brokerages: [{ id: B1, name: BRAND, website: null }, { id: B2, name: "Other Realty", website: null }],
      brokerage_brand_settings: [{ id: id(), brokerage_id: B1, website_url: SITE_A }, { id: id(), brokerage_id: B2, website_url: SITE_B }],
      tenant_custom_domains: [],
      website_visitors: [],
      behavioral_signals: [],
      site_activity: [],
      notifications: [],
      users: [{ id: U_A, brokerage_id: B1, user_type: "broker", created_at: iso(-90) }, { id: U_B, brokerage_id: B2, user_type: "broker", created_at: iso(-90) }],
      agents: [],
    }, { uuidIds: true, stampCreatedAt: true })
    G.__J.mem = tm
    const IP = "198.51.100.23", UA = "Mozilla/5.0 (TestKit) Guard/1.0"
    const PAGE = `${SITE_A}/listings/123?utm_source=google&utm_campaign=spring&gclid=Cj0KCQ-crosssite&email=pat%40example.test&contact_id=${C1}#gallery`
    const REF = `${SITE_A}/search?fbclid=IwAR-crosssite&q=3+bed`
    let pixelErr: string | null = null
    try {
      const { NextRequest } = await import("next/server")
      const pixel = await load("app/api/track/pixel/route.ts")
      const hit = (b: string, s: string, page: string, referer: string) => quiet(() => pixel.GET(new NextRequest(`https://app.test/api/track/pixel?b=${b}&s=${s}&p=${encodeURIComponent(page)}&utm_source=google`, { headers: { "x-forwarded-for": IP, "user-agent": UA, referer } })))
      const S1 = `sess-${id()}`
      await hit(B1, S1, PAGE, REF)
      for (let i = 0; i < 11; i++) await hit(B1, `sess-${id()}`, `${SITE_A}/${i % 2 ? "about" : "listings/123"}?utm_source=google`, `${SITE_A}/`)
      // the same visit fired at ANOTHER tenant (its page is not that tenant's site) and the same session id under another tenant
      await hit(B2, `sess-${id()}`, PAGE, REF)
      await hit(B2, S1, `${SITE_B}/`, `${SITE_B}/`)
      const rowsV = tm.tables.website_visitors ?? []
      const first = rowsV.find((r) => r.session_id === S1 && r.brokerage_id === B1)
      const ALLOWED = new Set(["id", "brokerage_id", "agent_id", "session_id", "page_url", "referrer", "utm_source", "utm_medium", "utm_campaign", "first_seen_at", "last_seen_at", "created_at"])
      const keys = first ? Object.keys(first) : []
      const serialized = JSON.stringify(first ?? {})
      check("T56 POSITIVE an anonymous visit to a tenant's page is recorded for THAT tenant (brokerage_id = the tenant whose registered site fired it)", !!first && first.brokerage_id === B1, first)
      check("T56 POSITIVE the stored visit, field by field, carries nothing that names the visitor: only page, referrer, campaign, tenant, a first-party session key and timestamps — no contact / lead id, no IP, no user agent",
        !!first && keys.every((k) => ALLOWED.has(k)) && first.contact_id == null && first.lead_id == null && !("ip_address" in first) && !("user_agent" in first) && !serialized.includes(IP) && !serialized.includes("TestKit"), { keys, first })
      check("T56 POSITIVE the stored page and referrer keep the path and campaign but drop the email, the contact id, the fragment and the cross-site click ids (gclid, fbclid)",
        !!first && first.page_url === `${SITE_A}/listings/123?utm_source=google&utm_campaign=spring` && first.referrer === `${SITE_A}/search?q=3+bed` && first.utm_source === "google" && !/gclid|fbclid|example\.test|%40|@|contact_id|#/.test(serialized), { page_url: first?.page_url, referrer: first?.referrer })
      check("T56 NEGATIVE the same visit is NOT counted for another tenant: a hit naming tenant B from tenant A's site writes nothing for B, and A's session id cannot be re-homed into B",
        rowsV.filter((r) => r.brokerage_id === B2).length === 0 && rowsV.filter((r) => r.session_id === S1).length === 1 && rowsV.filter((r) => r.brokerage_id === B1).length === 12, rowsV.map((r) => ({ b: r.brokerage_id === B1 ? "A" : "B", s: r.session_id })))
      const sts = await load("lib/kernel/site-traffic-insights.ts")
      const agg = sts.composeSiteInsights(rowsV.filter((r) => r.brokerage_id === B1).map((r) => ({ page: r.page_url, seconds: r.time_on_page_seconds ?? null, source: r.utm_source ?? r.referrer })))
      check("T56 POSITIVE the tenant-level aggregate counts the visits (busiest page with its visit count, top source) and holds no per-visitor field",
        agg.topPage?.visits >= 6 && agg.topSource === "google" && !JSON.stringify(agg).match(/sess-|ip|contact/i), agg)
      const run = await quiet(() => sts.runSiteTrafficInsights(tm, new Date(NOW)))
      const notes = tm.tables.notifications ?? []
      const noteA = notes.find((n) => n.user_id === U_A)
      check("T56 POSITIVE the tenant's principal reads the aggregate (a visit count, the busiest page, the top source) and nothing that names a visitor",
        run?.sent === 1 && !!noteA && noteA.brokerage_id === B1 && /\d+ visits/.test(String(noteA.body)) && !/sess-|198\.51|TestKit|gclid|fbclid|example\.test/.test(JSON.stringify(noteA)), { run, noteA })
      check("T56 NEGATIVE reading the aggregate gives a person in ANOTHER tenant nothing: no note reaches tenant B, and no row anywhere names tenant A's pages to B",
        notes.filter((n) => n.user_id === U_B || n.brokerage_id === B2).length === 0, notes.map((n) => ({ u: n.user_id === U_A ? "A" : "B", b: n.brokerage_id === B1 ? "A" : "B" })))
      // the widget tracker — the other visit writer
      const tb = await load("lib/lead-intelligence/track-behavior.ts")
      const tr = await quiet(() => tb.trackBehavior({ visitor_id: `fp-${id()}`, page_visited: "/home-value", time_spent: 42, ip_address: IP, user_agent: UA, brokerage_id: B1 }))
      const sig = (tm.tables.behavioral_signals ?? []).at(-1)
      const act = (tm.tables.site_activity ?? []).at(-1)
      check("T56 POSITIVE the widget tracker records the anonymous visit for its tenant WITHOUT the raw IP or the user agent (the visit row and its activity row)",
        tr?.success === true && !!sig && sig.brokerage_id === B1 && sig.ip_address == null && sig.user_agent == null && sig.contact_id == null && !!act && act.brokerage_id === B1 && act.contact_id == null && !JSON.stringify([sig, act]).includes(IP), { sig, act })
      check("T56 NEGATIVE the widget tracker refuses an untenanted visit (no row readable by every tenant)", (await quiet(() => tb.trackBehavior({ visitor_id: "x", page_visited: "/", time_spent: 1 }))).success === false)
    } catch (e) {
      pixelErr = (e as Error)?.message ?? String(e)
      check("T56 POSITIVE the tenant visit telemetry could be driven", false, pixelErr)
    }
    const binding = await load("lib/lead-intelligence/visitor-site-binding.ts").catch(() => ({}))
    const safe = (binding as any).privacySafeVisitUrl
    check("T56 POSITIVE CONTROL the URL reducer keeps what the aggregate needs (path, utm_*) and removes an email in any parameter",
      typeof safe === "function" && safe("https://a.example/p/1?utm_medium=cpc&ref=x") === "https://a.example/p/1?utm_medium=cpc&ref=x" && safe("https://a.example/?note=pat@example.test") === "https://a.example/" && safe("javascript:alert(1)") === null)
    G.__J.mem = mem
  }
  const pkg = raw("package.json")
  const FORBIDDEN_DEPS = /"(leadpipe[^"]*|@leadpipe\/[^"]*|socket\.io[^"]*|express|rb2b[^"]*|clearbit[^"]*|rrweb[^"]*|@fullstory\/[^"]*|hotjar[^"]*)"\s*:/i
  check("T56 NEGATIVE package.json carries no Leadpipe, socket.io, express, RB2B, Clearbit or session-replay dependency", pkg.length > 0 && !FORBIDDEN_DEPS.test(pkg), FORBIDDEN_DEPS.exec(pkg)?.[1])
  check("T56 POSITIVE CONTROL the dependency census recognises each forbidden name", ['"socket.io": "4.7.0",', '"express": "4.19.2",', '"@leadpipe/sdk": "1.0.0",', '"rrweb": "2.0.0",'].every((s) => FORBIDDEN_DEPS.test(s)) && !FORBIDDEN_DEPS.test('"express-rate-limit-x": "1"') === !/"express"\s*:/.test('"express-rate-limit-x": "1"'))
  const files: string[] = []
  const walk = (d: string) => { if (!existsSync(d)) return; for (const n of readdirSync(d)) { if (n === "node_modules" || n.startsWith(".")) continue; const p = join(d, n); statSync(p).isDirectory() ? walk(p) : /\.(ts|tsx|js|mjs)$/.test(n) && files.push(p) } }
  for (const d of ["app", "lib", "components", "hooks", "public"]) walk(join(ROOT, d))
  const TRACKER = /leadpipe|behavio(u)?r[-_ ]?tracker/i
  const trackerHits = files.filter((f) => TRACKER.test(f.slice(ROOT.length)) || TRACKER.test(stripComments(readFileSync(f, "utf8"))))
  check(`T56 NEGATIVE no Leadpipe and no uploaded "behavior tracker" anywhere in the product (${files.length} files, names and comment-stripped source)`, files.length > 1000 && trackerHits.length === 0, trackerHits.slice(0, 8).map((f) => f.slice(ROOT.length)))
  check("T56 POSITIVE CONTROL the tracker census recognises the names", TRACKER.test(stripComments(`import { track } from "./behavior-tracker"`)) && TRACKER.test(stripComments(`fetch("https://api.leadpipe.com")`)) && !TRACKER.test(stripComments(`// leadpipe is reference only\nconst x = 1`)))

  // ═══ §F CONTRACT FORMS ═══════════════════════════════════════════════════════════════════════════════════════════════════
  section("§F  contract forms come from approved / licensed packet sources — never AI-invented clauses")
  const fdi = await load("lib/forms/form-directory-intake.ts").catch((e) => ({ __err: String(e) }))
  const kinds: string[] = [...((fdi as any).FORM_LIBRARY_SOURCE_KINDS ?? [])]
  check(`FORMS NEGATIVE no form-library source kind is a model (${kinds.join(", ")})`, kinds.length > 0 && !kinds.some((k) => /ai|model|generat|llm|draft/i.test(k)))
  check("FORMS NEGATIVE an AI-draft add mode maps to no source kind", typeof (fdi as any).sourceKindForAdd === "function" && (fdi as any).sourceKindForAdd("ai_draft", false) === null && (fdi as any).sourceKindForAdd("generate", true) === null)
  check("FORMS POSITIVE CONTROL an upload maps to a source kind (the mapper is not refusing everything)", typeof (fdi as any).sourceKindForAdd === "function" && (fdi as any).sourceKindForAdd("upload", false) === "brokerage_upload")
  const rg = await load("lib/kernel/compliance/representation-gate.ts").catch((e) => ({ __err: String(e) }))
  const fsf = (rg as any).formStandingFinding
  check("FORMS NEGATIVE a form not in the directory is a REVIEW line and an expired license or a retired form is a HOLD — never a silent pass", typeof fsf === "function" && fsf({ id: "d", form_standing: { standing: "unknown", ref: "x" } })?.severity === "review" && fsf({ id: "d", form_standing: { standing: "license_expired", ref: "x" } })?.severity === "hold" && fsf({ id: "d", form_standing: { standing: "retired", ref: "x" } })?.severity === "hold")
  check("FORMS POSITIVE CONTROL a licensed, current form has no finding", typeof fsf === "function" && fsf({ id: "d", form_standing: { standing: "licensed_current", ref: "x" } }) === null)

  // ═══ §G THE LISTING "REQUEST MORE INFORMATION" DOOR (second follow-up) ═══════════════════════════════════════════════════════
  section("§G  listing_info_request — a server door: the listing's tenant, the ONE consent component, captureConsentedContact")
  {
    const LA = id(), LB = id(), LHIDDEN = id(), AG_A = id(), AG_B = id()
    const statuses = await load("lib/listings/listing-status-sync.ts").then((m) => m.publiclyVisibleListingStatuses()).catch(() => ["active"])
    const live = statuses[0] ?? "active"
    const lm = memSupabase({
      brokerages: [{ id: B1, name: BRAND }, { id: B2, name: "Other Realty" }],
      agents: [{ id: AG_A, brokerage_id: B1, first_name: "Ann", last_name: "Agent", user_id: null, is_active: true, team_id: null }, { id: AG_B, brokerage_id: B2, first_name: "Bo", last_name: "Agent", user_id: null, is_active: true, team_id: null }],
      listings: [
        { id: LA, brokerage_id: B1, agent_id: AG_A, status: live, deleted_at: null, address: "1 Harbor Way" },
        { id: LB, brokerage_id: B2, agent_id: AG_B, status: live, deleted_at: null, address: "2 Other St" },
        { id: LHIDDEN, brokerage_id: B1, agent_id: AG_A, status: "withdrawn_internal_only", deleted_at: null, address: "3 Hidden Rd" },
      ],
      contacts: [], leads: [], contact_consent_events: [], listing_inquiries: [], people: [], person_identities: [], lifecycle_events: [],
      agent_action_ledger: [], notifications: [], users: [], brokerage_brand_settings: [], privacy_acceptances: [],
    }, { uuidIds: true, stampCreatedAt: true })
    G.__J.mem = lm
    const ll = await load("app/actions/listing-landing.ts").catch((e) => ({ __err: String(e) }))
    const door = (ll as any).submitListingInquiry
    check("LISTING DOOR POSITIVE the server door exists (app/actions/listing-landing.ts submitListingInquiry)", typeof door === "function", (ll as any).__err)
    if (typeof door === "function") {
      const sub = (brand: string, sms: boolean) => cc.consentSubmissionFor({ serviceDelivery: true, marketing: { email: false, sms, voice: false, direct_mail: false } }, { door: "listing_inquiry", brandName: brand })
      // driven positive: a person asks about tenant A's listing and ticks the service box + the text box
      const ok = await drive(() => door({ listingId: LA, name: "Pat Buyer", email: "pat.inquiry@example.test", phone: PHONE, message: "Is it still available?", consent: sub(BRAND, true) }))
      const inqA = (lm.tables.listing_inquiries ?? []).filter((x) => x.listing_id === LA)
      const consA = (lm.tables.contact_consent_events ?? []).filter((x) => x.brokerage_id === B1)
      const contactA = (lm.tables.contacts ?? []).find((x) => x.email === "pat.inquiry@example.test")
      check("LISTING DOOR POSITIVE (driven) an inquiry with the service box ticked succeeds: one inquiry row pinned to the LISTING's tenant and linked to the contact",
        (ok.r as any)?.success === true && inqA.length === 1 && inqA[0].brokerage_id === B1 && !!contactA && contactA.brokerage_id === B1 && inqA[0].metadata?.contact_id === contactA.id, { r: ok.r, threw: ok.threw, inqA, contactA: contactA && { id: contactA.id, b: contactA.brokerage_id } })
      check("LISTING DOOR POSITIVE (driven) the ticks are recorded through the one consent writer with the listing_inquiry wording version, naming the tenant",
        consA.length >= 2 && consA.every((x) => String(x.consent_text_version) === `${cc.CONSENT_COMPONENT_VERSION}:listing_inquiry` && String(x.consent_text).includes(BRAND)), consA.map((x) => ({ v: x.consent_text_version, t: String(x.consent_text).slice(0, 60) })))
      // tenant negative: a body that names ANOTHER tenant changes nothing — the tenant is the listing row's
      const before = { inq: (lm.tables.listing_inquiries ?? []).length, cons: (lm.tables.contact_consent_events ?? []).length }
      const forged = await drive(() => door({ listingId: LB, brokerageId: B1, brokerage_id: B1, name: "Sam Seeker", email: "sam@example.test", phone: null, message: null, consent: sub("Other Realty", false) } as any))
      const inqB = (lm.tables.listing_inquiries ?? []).filter((x) => x.listing_id === LB)
      const contactB = (lm.tables.contacts ?? []).find((x) => x.email === "sam@example.test")
      check("LISTING DOOR NEGATIVE (tenant) a body naming tenant A for tenant B's listing writes to B only: the inquiry, the contact and the consent all carry B; nothing lands in A",
        (forged.r as any)?.success === true && inqB.length === 1 && inqB[0].brokerage_id === B2 && contactB?.brokerage_id === B2 && (lm.tables.contact_consent_events ?? []).slice(before.cons).every((x) => x.brokerage_id === B2) && (lm.tables.listing_inquiries ?? []).filter((x) => x.brokerage_id === B1).length === 1, { r: forged.r, inqB, contactB: contactB && contactB.brokerage_id })
      const hiddenBefore = (lm.tables.listing_inquiries ?? []).length
      const hidden = await drive(() => door({ listingId: LHIDDEN, name: "Pat", email: "x@example.test", consent: sub(BRAND, false) }))
      const unknown = await drive(() => door({ listingId: id(), name: "Pat", email: "y@example.test", consent: sub(BRAND, false) }))
      check("LISTING DOOR NEGATIVE (tenant) a listing that is not publicly visible, or does not exist, answers not found and writes nothing", (hidden.r as any)?.success === false && (unknown.r as any)?.success === false && (lm.tables.listing_inquiries ?? []).length === hiddenBefore)
      // c15:2026-12-07 has no service box; a body saying the request was NOT made under the service line is what is refused.
      const noBox = await drive(() => door({ listingId: LA, name: "Lee", email: "lee@example.test", consent: { ...cc.consentSubmissionFor(cc.EMPTY_CONSENT_VALUE, { door: "listing_inquiry", brandName: BRAND }), service_delivery: false } }))
      const malformed = await drive(() => door({ listingId: LA, name: "Lee", email: "lee@example.test", consent: { c15: true, version: "c15:1999-01-01", door: "listing_inquiry", service_delivery: true, marketing: {} } }))
      check("LISTING DOOR NEGATIVE an unticked service box or a malformed submission is refused and records nothing (no contact, no consent, no inquiry)",
        (noBox.r as any)?.success === false && (malformed.r as any)?.success === false && !(lm.tables.contacts ?? []).some((x) => x.email === "lee@example.test") && (lm.tables.listing_inquiries ?? []).length === hiddenBefore)
      const smsOnlyPhone = (lm.tables.contacts ?? []).find((x) => x.email === "sam@example.test")
      check("LISTING DOOR NEGATIVE no phone is kept without a phone consent (Sam gave none)", !!smsOnlyPhone && !smsOnlyPhone.phone)
    }
    const form = code("app/listings/[listingId]/public-info-form.tsx")
    check("LISTING DOOR NEGATIVE the public form no longer writes from the browser (no public client import, no capture-table insert)", form.length > 0 && !/@\/lib\/supabase\/client/.test(form) && !/\.from\(\s*["']listing_inquiries["']\s*\)\s*\.insert/.test(form))
    check("LISTING DOOR POSITIVE CONTROL the same census recognises the old browser write", /@\/lib\/supabase\/client/.test(`import { createClient } from "@/lib/supabase/client"`) && /\.from\(\s*["']listing_inquiries["']\s*\)\s*\.insert/.test(`supabase.from("listing_inquiries").insert({})`))
    G.__J.mem = mem
  }

  // ═══ §H RECRUITING AND PLATFORM CONSENT CONTROLS (second follow-up) ══════════════════════════════════════════════════════════
  section("§H  recruiting follow-up consent and the platform's held marketing box")
  {
    const plat = (cc.CONSENT_WORDING_STORE ?? []).find((e: ConsentWordingEntry) => e.key === "platform_marketing_email_opt_in")
    check("PLATFORM WORDING POSITIVE the platform marketing box is a versioned DRAFT in the one store, email only", !!plat && plat.status === "draft_requires_approval" && /\.draft$/.test(plat.version) && plat.channels.length === 1 && plat.channels[0] === "email")
    check("PLATFORM WORDING NEGATIVE it is HELD with no approval (a tick on it is never read as a live opt-in)", !!plat && cc.consentWordingActivation(plat, [], sha).state === "held")
    const growth = code("app/actions/superadmin/platform-growth.ts")
    check("PLATFORM WORDING POSITIVE the door records key, version, the server-rendered text, its hash and the activation state — and an unticked box records nothing",
      /activation_state:\s*now\.state/.test(growth) && /text_sha256:/.test(growth) && /input\.given !== true\) return null/.test(growth) && /input\.version !== now\.version\) return null/.test(growth))
    const rec = code("app/recruiting/[brokerageSlug]/actions.ts")
    check("RECRUITING POSITIVE the door refuses without the service box and records each ticked box through the one consent writer, tenant from the slug",
      /parseConsentSubmission\(input\.consent\)/.test(rec) && /!consentSub\.service_delivery/.test(rec) && /persistContactConsent\(\{[^}]*brokerageId:\s*brokerage\.id/s.test(rec) && /brandName:\s*brokerage\.name/.test(rec))
    // driven: the recruiting door's consent half — the rows it writes carry the web_form version and the brokerage's name
    const rm = memSupabase({
      brokerages: [{ id: B1, name: BRAND, slug: "harbor", is_active: true, archived_at: null, deleted_at: null }],
      recruits: [], users: [], agents: [], contact_consent_events: [], notifications: [], public_rate_limits: [], users_roles: [],
    }, { uuidIds: true, stampCreatedAt: true })
    G.__J.mem = rm
    const ra = await load("app/recruiting/[brokerageSlug]/actions.ts").catch((e) => ({ __err: String(e) }))
    if (typeof (ra as any).submitRecruitInquiry === "function") {
      const sub = cc.consentSubmissionFor({ serviceDelivery: true, marketing: { email: false, sms: false, voice: false, direct_mail: false } }, { door: "web_form", brandName: BRAND, offered: [] })
      const okR = await drive(() => (ra as any).submitRecruitInquiry({ brokerageSlug: "harbor", firstName: "Rae", lastName: "Recruit", email: "rae@example.test", phone: PHONE, consent: sub }))
      const noR = await drive(() => (ra as any).submitRecruitInquiry({ brokerageSlug: "harbor", firstName: "Nil", lastName: "Box", email: "nil@example.test", phone: PHONE, consent: { ...cc.consentSubmissionFor(cc.EMPTY_CONSENT_VALUE, { door: "web_form", brandName: BRAND, offered: [] }), service_delivery: false } }))
      const rrows = rm.tables.contact_consent_events ?? []
      const recruit = (rm.tables.recruits ?? []).find((x) => x.email === "rae@example.test")
      check(`RECRUITING POSITIVE (driven) the follow-up line files the recruit and writes one consent row per channel: tenant B1, version ${cc.CONSENT_COMPONENT_VERSION}:web_form, the brokerage named, the recruit id in evidence`,
        (okR.r as any)?.success === true && !!recruit && rrows.length === 2 && rrows.every((x) => x.brokerage_id === B1 && x.consent_text_version === `${cc.CONSENT_COMPONENT_VERSION}:web_form` && String(x.consent_text).includes(BRAND) && x.evidence?.recruit_id === recruit.id && x.contact_id == null), { r: okR.r, threw: okR.threw, rows: rrows.map((x) => ({ v: x.consent_text_version, e: x.evidence })) })
      check("RECRUITING NEGATIVE (driven) an unticked box is refused and files nothing", (noR.r as any)?.success === false && !(rm.tables.recruits ?? []).some((x) => x.email === "nil@example.test"))
    } else check("RECRUITING POSITIVE (driven) the recruiting door loads under the harness", false, (ra as any).__err)
    G.__J.mem = mem
  }

  console.log(`\n${passed} passed, ${failed} failed`)
  console.log(failed === 0 ? "WAVE158_J_PASS" : "WAVE158_J_FAIL")
  if (failed) for (const f of fails) console.log(`  FAILED: ${f}`)
  console.log("\nBLIND SPOTS: the in-memory client has no row security, CHECK or FK; quiet hours depend on the run's clock, so a positive control accepts a quiet-hours hold (never a consent block); the campaign-email door is source-checked, its decision driven; the inventory's sentence fields (collects, purpose, retention…) are judged by a reviewer — notice links, the C15 component and each row's source checks are verified against comment-stripped source (a check sees a pattern, not a rendered page); the listing door is driven on the in-memory client with the real capture door (enrichment / welcome effects run best-effort there); the recruiting door is driven for its consent half only; the finder misses a capture that writes an unlisted table through no door with no email / tel input; drafts are judged for shape and status, never for legal sufficiency (counsel's call); the Leadpipe / tracker census is a name census; @vercel/analytics (aggregate, no person identification) is present and allowed.")
  process.exit(failed === 0 ? 0 : 1)
}

main().catch((e) => { console.error(e); console.log(`\n${passed} passed, ${failed + 1} failed\nWAVE158_J_FAIL`); process.exit(1) })
