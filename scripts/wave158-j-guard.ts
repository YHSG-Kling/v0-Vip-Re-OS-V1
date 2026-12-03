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
const C1 = id(), C2 = id(), C3 = id(), C4 = id(), CX = id()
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
const quiet = async <T>(fn: () => Promise<T>): Promise<T> => {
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
    contacts: [contact(C1, B1), contact(C2, B1), contact(C3, B1, { opt_out_channels: ["all"] }), contact(C4, B1), contact(CX, B2)],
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
  const judged = inv.judgeInventory(ROOT, [{ file: "app/planted/page.tsx", signals: ["S4_public_input"] }])
  check("INVENTORY NEGATIVE a planted capture with no registry row FAILS (is listed unregistered)", judged.unregistered.some((u: any) => u.file === "app/planted/page.tsx"))
  const liar = inv.judgeInventory(ROOT, [], [{ ...inv.CAPTURE_SURFACES.find((x: any) => x.key === "recruiting"), key: "liar", noticeFiles: ["app/login/page.tsx"] }])
  check("INVENTORY NEGATIVE a row claiming a notice link its file does not carry is caught (app/login/page.tsx has none)", liar.unverified.some((u: any) => u.key === "liar"))
  const keys = new Set(r.rows.map((x: any) => x.key))
  check("INVENTORY POSITIVE the Batch-1 surfaces are rows: 158E seller intake, 158G voice consent, 158A client authorization", ["seller_intake", "voice_clone_consent", "deal_mobility_authorization"].every((k) => keys.has(k)))
  const intake = r.rows.find((x: any) => x.key === "seller_intake")
  check("INVENTORY POSITIVE the seller intake row states the purpose and that answering is VOLUNTARY, and is NOT marked complete while its notice at collection is held", !!intake && /voluntary/i.test(intake.purpose) && intake.complete === false)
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
    const sub = cc.consentSubmissionFor({ serviceDelivery: true, marketing: { email: true, sms: true, voice: door !== "home_value", direct_mail: false } }, { door, brandName: BRAND })
    const grants = cc.consentGrantsFor(sub, wording, { email: true, phone: true })
    for (const g of grants.filter((x: any) => x.given)) {
      await quiet(() => rcc.persistContactConsent({ brokerageId: B1, contactId: cid, consentText: g.text, consentSource: door, consented: true, channel: g.family, stampPartyColumns: false, client: mem,
        scope: { textVersion: g.textVersion, purposes: g.purposes, channels: g.channels, idempotencyKey: `${door}:${g.family}:${g.slot}` } }))
    }
    if (typeof rcc.readPromotionalContactDecision !== "function") { readbacks.push(null); continue }
    readbacks.push(await quiet(() => rcc.readPromotionalContactDecision(mem, { brokerageId: B1, contactId: cid, channel: "sms", purpose: "market_updates", promotional: true })))
  }
  const rows = mem.tables.contact_consent_events ?? []
  check(`T43 POSITIVE every ticked box wrote ONE scoped consent row with its version, hash, purposes and channels (${rows.length} rows)`, rows.length >= 9 && rows.every((x) => /^c15:2026-11-01:/.test(String(x.consent_text_version)) && typeof x.consent_text_hash === "string" && Array.isArray(x.purposes) && Array.isArray(x.channels)))
  check("T43 POSITIVE the stored wording names the tenant (the form owner's brand), never a placeholder", rows.length > 0 && rows.every((x) => String(x.consent_text).includes(BRAND) && !/\{brand\}|\{brokerageName\}/.test(String(x.consent_text))))
  for (const [i, door] of doors.entries()) {
    const d = readbacks[i]
    const row = d?.consentEventId ? rows.find((x) => x.id === d.consentEventId) : null
    check(`T43 POSITIVE readback (${door}): a promotional text is allowed on the consent record, and the decision names the row, its version c15:2026-11-01:${door} and its hash`,
      !!d && d.allowed === true && d.basis === "consent_record" && d.consentTextVersion === `c15:2026-11-01:${door}` && !!row && d.consentTextHash === row.consent_text_hash && d.consentTextHash === sha(String(row.consent_text)), d)
  }
  // a service-delivery box only (no marketing box ticked) never covers a campaign
  const svcOnly = id()
  mem.tables.contacts.push(contact(svcOnly, B1))
  {
    const wording = cc.consentComponentWording({ door: "web_form", brandName: BRAND })
    const sub = cc.consentSubmissionFor({ serviceDelivery: true, marketing: { email: false, sms: false, voice: false, direct_mail: false } }, { door: "web_form", brandName: BRAND })
    for (const g of cc.consentGrantsFor(sub, wording, { email: true, phone: true }).filter((x: any) => x.given)) {
      await quiet(() => rcc.persistContactConsent({ brokerageId: B1, contactId: svcOnly, consentText: g.text, consentSource: "web_form", consented: true, channel: g.family, stampPartyColumns: false, client: mem, scope: { textVersion: g.textVersion, purposes: g.purposes, channels: g.channels, idempotencyKey: `svc:${g.family}` } }))
    }
  }
  const svcDecision: PromotionalContactDecision | null = typeof rcc.readPromotionalContactDecision === "function" ? await quiet(() => rcc.readPromotionalContactDecision(mem, { brokerageId: B1, contactId: svcOnly, channel: "sms", purpose: "market_updates", promotional: true })) : null
  const svcServicing = typeof rcc.readPromotionalContactDecision === "function" ? await quiet(() => rcc.readPromotionalContactDecision(mem, { brokerageId: B1, contactId: svcOnly, channel: "sms", purpose: "requested_information", promotional: false })) : null
  check("T43 NEGATIVE a service-delivery box (\"contact me about my request\") never covers a promotional text — purpose_not_covered", !!svcDecision && svcDecision.allowed === false && svcDecision.basis === "purpose_not_covered", svcDecision)
  check("T43 POSITIVE CONTROL the same service-only person may still be texted about their request (servicing is not refused)", !!svcServicing && svcServicing.allowed === true, svcServicing)
  // unticked boxes and malformed submissions write nothing
  {
    const before = rows.length
    const wording = cc.consentComponentWording({ door: "lead_magnet", brandName: BRAND })
    const sub = cc.consentSubmissionFor(cc.EMPTY_CONSENT_VALUE, { door: "lead_magnet", brandName: BRAND })
    const given = cc.consentGrantsFor(sub, wording, { email: true, phone: true }).filter((x: any) => x.given)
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
      : !!allowedLog && /^c15:2026-11-01:qr_landing$/.test(String(allowedLog.details?.consent_decision?.consent_text_version)) && !!allowedLog.details?.consent_decision?.consent_event_id && allowedLog.details?.consent_decision?.privacy?.state === "none", allowedLog?.details)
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
  const aiNo = await drive(() => gate.enforceTCPACompliance({ channel: "call", phone: PHONE, contactId: C4, brokerageId: B1, artificialVoice: true }))
  const humanCall = await drive(() => gate.enforceTCPACompliance({ channel: "call", phone: PHONE, contactId: C4, brokerageId: B1 }))
  check("T44 NEGATIVE an AI / cloned-voice call is refused when the person's voice consent does not name an artificial voice", (aiNo.r as any)?.allowed === false && (aiNo.r as any)?.blockReason === "no_consent", aiNo)
  check("T44 POSITIVE CONTROL the same person may be called by a person (the refusal is about the artificial voice, not the call)", notConsentBlocked(humanCall.r), humanCall)
  check("T44 POSITIVE the AI outbound call stack declares its calls artificial-voice at the gate", /artificialVoice:\s*true/.test(code("lib/voice/outbound-call-gates.ts")))
  // another tenant's contact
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
  check("WORDING POSITIVE the TCPA draft is separate from servicing, says consent is not a condition of purchase, names an artificial / AI voice, and states STOP", !!pewc && /not (required to agree as )?a condition of (buying|purchas)/i.test(pewc.template) && /artificial or prerecorded voice/i.test(pewc.template) && /STOP/.test(pewc.template) && !pewc.purposes.includes("requested_information"))
  check("WORDING NEGATIVE no draft is held as live: each reads HELD with no approval", drafts.length > 0 && drafts.every((d) => cc.consentWordingActivation(d, [], sha).state === "held"))
  if (pewc) {
    const exact = { name: pewc.key, version_label: pewc.version, content_sha256: sha(pewc.template), approval_status: "approved", is_active: true, approved_by: id(), approved_at: iso(-1) }
    check("WORDING POSITIVE CONTROL an approval of the EXACT version and text activates it", cc.consentWordingActivation(pewc, [exact], sha).state === "active")
    check("WORDING NEGATIVE an approval of another version, of other text, without an approver, or inactive, does NOT activate it", [
      { ...exact, version_label: "tcpa-pewc-1999.draft" }, { ...exact, content_sha256: sha(pewc.template + " ") }, { ...exact, approved_by: null }, { ...exact, is_active: false }, { ...exact, approval_status: "pending" },
    ].every((row) => cc.consentWordingActivation(pewc, [row], sha).state === "held"))
    mem.tables.platform_contract_templates = [{ ...exact, contract_type: "consent_wording" }]
    const live = typeof rcc.resolveConsentWordingActivation === "function" ? await quiet(() => rcc.resolveConsentWordingActivation(mem, pewc.key)) : null
    mem.tables.platform_contract_templates = [{ ...exact, contract_type: "privacy_notice" }]
    const wrongType = typeof rcc.resolveConsentWordingActivation === "function" ? await quiet(() => rcc.resolveConsentWordingActivation(mem, pewc.key)) : null
    check("WORDING POSITIVE the server reader activates on the recorded approval row (contract_type consent_wording) and HOLDS on any other row", live?.state === "active" && wrongType?.state === "held", { live, wrongType })
  } else check("WORDING POSITIVE CONTROL an exact approval activates", false, "no tcpa_express_written_consent entry")
  const m1291 = code("supabase/migrations/m1291-a-consent-wording-version-is-approved-as-a-template-row-before-it-goes-live.sql")
  check("WORDING POSITIVE the approval row's vocabulary is a written migration in this lane's range (m1291 admits 'consent_wording'; WRITTEN, NOT APPLIED)", /'consent_wording'/.test(m1291) && /WRITTEN, NOT APPLIED/.test(raw("supabase/migrations/m1291-a-consent-wording-version-is-approved-as-a-template-row-before-it-goes-live.sql")))
  const voicePtr = store.find((e) => e.key === "voice_clone_owner_consent")
  const contractVersion = /version:\s*"(voice-consent-[^"]+)"/.exec(raw("lib/did/contract.ts"))?.[1] ?? null
  check(`WORDING POSITIVE the voice-owner pointer's version equals 158G's VOICE_CONSENT_WORDING (${contractVersion})`, !!voicePtr && !!contractVersion && voicePtr.version === contractVersion && voicePtr.template === null)
  const didc = await load("lib/did/contract.ts").catch((e) => ({ __err: String(e) }))
  check("WORDING NEGATIVE marketing_call_tcpa never satisfies the voice owner's consent (and the reverse)", typeof (didc as any).consentKindSatisfies === "function" && (didc as any).consentKindSatisfies("marketing_call_tcpa", "voice_clone_owner") === false && (didc as any).consentKindSatisfies("voice_clone_owner", "marketing_call_tcpa") === false)
  check("WORDING POSITIVE CONTROL a kind satisfies itself", typeof (didc as any).consentKindSatisfies === "function" && (didc as any).consentKindSatisfies("voice_clone_owner", "voice_clone_owner") === true)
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

  console.log(`\n${passed} passed, ${failed} failed`)
  console.log(failed === 0 ? "WAVE158_J_PASS" : "WAVE158_J_FAIL")
  if (failed) for (const f of fails) console.log(`  FAILED: ${f}`)
  console.log("\nBLIND SPOTS: the in-memory client has no row security, CHECK or FK; quiet hours depend on the run's clock, so a positive control accepts a quiet-hours hold (never a consent block); the campaign-email door is source-checked, its decision driven; the inventory's sentence fields (collects, purpose, retention…) are judged by a reviewer — only notice links and the C15 component are verified against source; the finder misses a capture that writes an unlisted table through no door with no email / tel input; drafts are judged for shape and status, never for legal sufficiency (counsel's call); the Leadpipe / tracker census is a name census; @vercel/analytics (aggregate, no person identification) is present and allowed.")
  process.exit(failed === 0 ? 0 : 1)
}

main().catch((e) => { console.error(e); console.log(`\n${passed} passed, ${failed + 1} failed\nWAVE158_J_FAIL`); process.exit(1) })
