#!/usr/bin/env tsx
/**
 * scripts/wave157-o3-guard.ts — test:wave157-o3 (wave 157, lane 157O.3: "every redundant act is a migration, not a deletion
 * quota" — owner D25 merge-before-retire, D26 the four product doors). Acceptance tests owned: W157-39, W157-40, and one driven
 * positive + one driven negative per D26 door (D26-EMAIL, D26-SCORE, D26-DEAL, D26-VENDOR).
 *
 * §R THE RETIREMENT RULE (derived, never a waypoint): for each owner-held "retire onto a survivor" row this lane owns, the old path
 *    is either still present, or it is gone AND its unique capability was PROVEN through the survivor in this run (a driven parity
 *    probe). "Gone without parity" is a failure. NEGATIVE CONTROL: the verdict function refuses retired-without-parity; and for
 *    W157-40 (whose callers switch after lane 157M.1 merges) the MEASURED parity is fed to a simulated deletion — it must refuse.
 * §39 W157-39 (DRIVEN, SIMULATED): the canonical note writer (app/actions/contacts.ts addContactNote) mirrors a note to the
 *    tenant's own GoHighLevel through lib/crm/sync.ts syncContactNoteToCRM — counted GHL seam, one receipt; negatives: a private
 *    note, a platform-scope credential, another tenant's contact, a replayed sync — each with ZERO provider calls.
 * §40 W157-40 (DRIVEN, SIMULATED): the parity probe drives the old door (scheduleListingAppointment) and the survivor
 *    (createAppointment) on identical worlds and compares the LISTING-side writes (stage → APPOINTMENT_SET, appointment_at,
 *    appointment_event_id). POSITIVE CONTROL: the probe sees the writes on the old door. The survivor's gap is REPORTED, and the
 *    retirement is held (§R) — lane 157M.1 owns the booking files now.
 * §C  the contingency-cleared retirement: the survivor (lib/transactions/deadline-monitor.ts raiseMilestoneOverdue) is driven —
 *    an overdue contingency is raised CRITICAL with one receipt; a cleared one is not; another tenant's is unreadable.
 * §K  the cost-breakdown retirement: the deterministic survivor (saveClosingCostEstimateAction) is driven — deterministic total,
 *    rows on the deal's tenant, a refusal with nothing written, an actual never overwritten, another tenant refused, ZERO model calls.
 * §D  the four D26 doors, each DRIVEN with a positive and negatives, plus its UI control read on stripped source.
 *
 * RED AT BASE: W157O3_ROOT=<pre-wave tree> loads that tree's modules (the in-memory client and the stripper come from this tree).
 * TIME: every date is derived from this run's clock; the 20-hour freshness window of the score scheduler is its own check.
 * BLIND SPOTS are printed at the end.
 */
import { registerHooks } from "node:module"
import { readFileSync, existsSync, statSync } from "node:fs"
import { pathToFileURL } from "node:url"
import { join } from "node:path"
import { memSupabase, type MemClient, type Row } from "./in-memory-supabase"
import { stripComments, blankComments } from "./strip-comments"

const WT = process.cwd()
const ROOT = process.env.W157O3_ROOT || WT
let passed = 0, failed = 0
const fails: string[] = []
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; console.log(`  ✓ ${name}`) } else { failed++; fails.push(name); console.log(`  ✗ ${name}${detail === undefined ? "" : ` — ${String(typeof detail === "string" ? detail : JSON.stringify(detail)).slice(0, 400)}`}`) }
}
const section = (s: string) => console.log(`\n═══ ${s} ═══`)
const raw = (f: string) => { const p = join(ROOT, f); return existsSync(p) ? readFileSync(p, "utf8") : "" }

// ── the world ───────────────────────────────────────────────────────────────────────────────────────────────────────────
const u = (p: string, n: number) => `${p}${String(n).padStart(7, "0")}-0000-4000-8000-000000001573`
const B1 = u("b", 1), B2 = u("b", 2)
const U_BROKER = u("a", 1), U_AGENT = u("a", 2), U_AGENT2 = u("a", 3), U_X = u("a", 9)
const AG_BR = u("e", 1), AG_A = u("e", 2), AG_B = u("e", 3), AG_X = u("e", 9)
const C_A = u("c", 1), C_X = u("c", 9), L_A = u("1", 1), L_X = u("1", 9)
const TX_A = u("9", 1), TX_X = u("9", 9)
const EC_A = u("2", 1), EC_B = u("2", 2), EC_X = u("2", 9), EC_SENT = u("2", 3)
const VI_DRAFT = u("3", 1), VI_PAID = u("3", 2), VI_CHARGE = u("3", 3), V1 = u("4", 1)
const MS_OVER = u("5", 1), MS_CLEARED = u("5", 2), MS_X = u("5", 9)
const NOW = new Date()
const isoDays = (d: number) => new Date(NOW.getTime() + d * 86_400_000).toISOString()

function seedWorld(): MemClient {
  return memSupabase({
    brokerages: [{ id: B1, plan_tier: "brokerage", state: "FL" }, { id: B2, plan_tier: "brokerage", state: "FL" }],
    users: [
      { id: U_BROKER, brokerage_id: B1, user_type: "broker", first_name: "Bea", last_name: "Broker", email: "bea@example.test" },
      { id: U_AGENT, brokerage_id: B1, user_type: "agent", first_name: "Ann", last_name: "Agent", email: "ann@example.test" },
      { id: U_AGENT2, brokerage_id: B1, user_type: "agent", first_name: "Ben", last_name: "Agent", email: "ben@example.test" },
      { id: U_X, brokerage_id: B2, user_type: "broker", first_name: "Xavi", last_name: "Other", email: "x@example.test" },
    ],
    agents: [
      { id: AG_BR, user_id: U_BROKER, brokerage_id: B1 }, { id: AG_A, user_id: U_AGENT, brokerage_id: B1 },
      { id: AG_B, user_id: U_AGENT2, brokerage_id: B1 }, { id: AG_X, user_id: U_X, brokerage_id: B2 },
    ],
    contacts: [
      { id: C_A, brokerage_id: B1, agent_id: AG_A, first_name: "Sam", last_name: "Seller", email: "sam@example.test", phone: "+15555550101", contact_type: "seller" },
      { id: C_X, brokerage_id: B2, agent_id: AG_X, first_name: "Other", last_name: "Client", email: "other@example.test", contact_type: "seller" },
    ],
    listings: [
      { id: L_A, brokerage_id: B1, agent_id: AG_A, address: "1 Fixture Way", lifecycle_stage: "LEAD", status: "draft", seller_contact_id: C_A, state: "FL" },
      { id: L_X, brokerage_id: B2, agent_id: AG_X, address: "9 Other St", lifecycle_stage: "LEAD", status: "draft", seller_contact_id: C_X, state: "FL" },
    ],
    transactions: [
      { id: TX_A, brokerage_id: B1, agent_id: AG_A, buyer_agent_id: null, seller_agent_id: null, deal_type: "buyer", purchase_price: 400000, status: "under_contract", stage: "UNDER_CONTRACT", property_address: "1 Fixture Way", client_name: "Sam Seller" },
      { id: TX_X, brokerage_id: B2, agent_id: AG_X, buyer_agent_id: null, seller_agent_id: null, deal_type: "buyer", purchase_price: 900000, status: "under_contract", stage: "UNDER_CONTRACT", property_address: "9 Other St", client_name: "Other" },
      // A CLOSED deal making C_A a past client (the past-clients reader lists only those).
      { id: u("9", 5), brokerage_id: B1, agent_id: AG_A, contact_id: C_A, deal_type: "seller", purchase_price: 350000, status: "closed", close_date: isoDays(-400).slice(0, 10), property_address: "5 Past Way" },
    ],
    transaction_milestones: [
      { id: MS_OVER, transaction_id: TX_A, brokerage_id: B1, milestone_name: "inspection_deadline", title: "Home Inspection", target_date: isoDays(-2), status: "pending" },
      { id: MS_CLEARED, transaction_id: TX_A, brokerage_id: B1, milestone_name: "financing_deadline", title: "Financing Approval", target_date: isoDays(-2), status: "completed" },
      { id: MS_X, transaction_id: TX_X, brokerage_id: B2, milestone_name: "appraisal_deadline", title: "Appraisal", target_date: isoDays(-2), status: "pending" },
    ],
    cost_breakdown_tracking: [],
    // WAVE 159 (lane 159A3): email_campaigns.agent_id and newsletter_subscribers.agent_id are agents.id (scripts/schema-fk-map.ts);
    // these rows held users.id — rows the live FK refuses (23503) — which is how sendEmailCampaign's agents-vs-users comparison
    // passed here. The ids are now the agents rows; every assertion below is unchanged.
    email_campaigns: [
      { id: EC_A, brokerage_id: B1, agent_id: AG_A, created_by: U_AGENT, status: "draft", campaign_name: "Spring", subject_line: "Hello", content: "<p>Hi</p>" },
      { id: EC_B, brokerage_id: B1, agent_id: AG_B, created_by: U_AGENT2, status: "draft", campaign_name: "Ben's", subject_line: "Hi", content: "<p>Hi</p>" },
      { id: EC_SENT, brokerage_id: B1, agent_id: AG_A, created_by: U_AGENT, status: "sent", campaign_name: "Old", subject_line: "Old", content: "<p>Old</p>" },
      { id: EC_X, brokerage_id: B2, agent_id: AG_X, created_by: U_X, status: "draft", campaign_name: "Theirs", subject_line: "X", content: "<p>X</p>" },
    ],
    vendors: [{ id: V1, brokerage_id: B1, name: "Fixture Photo", email: "vendor@example.test", invited_by_user_id: U_AGENT, invited_by_team_id: null }],
    vendor_invoices: [
      { id: VI_DRAFT, brokerage_id: B1, vendor_id: V1, billed_to: "brokerage", status: "draft", total_amount: 250, invoice_number: "B-1", line_items: [] },
      { id: VI_PAID, brokerage_id: B1, vendor_id: V1, billed_to: "brokerage", status: "paid", total_amount: 100, invoice_number: "B-2", line_items: [] },
      { id: VI_CHARGE, brokerage_id: B1, vendor_id: V1, billed_to: "vendor", status: "draft", total_amount: 75, invoice_number: "VC-1",
        line_items: [{ description: "Event", quantity: 1, unitPrice: 75, amount: 75 }, { type: "charge_attribution", scope: "agent", user_id: U_AGENT, team_id: null, description: "Raised by agent", quantity: 0, unitPrice: 0, amount: 0 }] },
    ],
    lifetime_customer_touchpoints: [
      { id: u("6", 1), brokerage_id: B1, contact_id: C_A, agent_id: AG_A, status: "sent", sent_date: isoDays(-30).slice(0, 10), scheduled_date: isoDays(-30).slice(0, 10), engagement_data: { replied: true } },
      { id: u("6", 2), brokerage_id: B1, contact_id: C_A, agent_id: AG_A, status: "sent", sent_date: isoDays(-3).slice(0, 10), scheduled_date: isoDays(-3).slice(0, 10), engagement_data: {} },
      // A row whose tenant does NOT own the contact (C_X is B2's) — the scorer must refuse it, never write a score for it.
      { id: u("6", 9), brokerage_id: B1, contact_id: C_X, agent_id: AG_A, status: "sent", sent_date: isoDays(-1).slice(0, 10), scheduled_date: isoDays(-1).slice(0, 10), engagement_data: {} },
    ],
    // Each campaign agent's subscriber list (the sender's broadcast path): two recipients per campaign.
    newsletter_subscribers: [AG_A, AG_B].flatMap((a, i) => [1, 2].map((n) => ({ id: u("3", 10 * (i + 1) + n), brokerage_id: B1, agent_id: a, email: `sub${i}${n}@example.org`, contact_id: null, status: "subscribed" }))),
    email_sends: [], newsletter_sends: [], contact_segments: [],
    client_engagement_scores: [], referrals: [], contact_notes: [], calendar_events: [], agent_action_ledger: [], activities: [],
    lifecycle_events: [], listing_stage_history: [], automation_errors: [], notifications: [], timeline_entries: [], transaction_timeline: [],
  }, { uuidIds: true, unique: { agent_action_ledger: [["idempotency_key"]] } })
}

// ── counted seams ───────────────────────────────────────────────────────────────────────────────────────────────────────
const G = globalThis as any
G.__O3 = {
  mem: seedWorld() as MemClient, seat: null as string | null, conn: null as any,
  calls: { ghlContact: [] as any[], ghlNote: [] as any[], ghlCall: [] as any[], prep: 0, model: 0, campaignSend: [] as string[], email: [] as any[], zoom: 0, policy: 0 },
  sess: () => Object.assign(G.__O3.mem, { auth: { getUser: async () => ({ data: { user: G.__O3.seat ? { id: G.__O3.seat, email: "seat@example.test", user_metadata: {} } : null }, error: null }) } }),
}
const STUBS: Record<string, string> = {
  "lib/supabase/server.ts": "export async function createClient(){ return globalThis.__O3.sess() }; export async function createServerClient(){ return globalThis.__O3.sess() }",
  "lib/supabase/service.ts": "export function createServiceClient(){ return globalThis.__O3.sess() }",
  "lib/connections/resolve-scoped.ts": "export async function resolveScopedConnection(p){ const c = globalThis.__O3.conn; return c && (!c.provider || c.provider === p) ? c : null }",
  "services/goHighLevelService.ts": "export async function syncContactToGHL(c, o){ globalThis.__O3.calls.ghlContact.push({ c, o }); return { success: true, contactId: 'ghl-contact-1', action: 'created' } }; export async function addGHLContactNote(id, note, o){ globalThis.__O3.calls.ghlNote.push({ id, note, o }); return { success: true, noteId: 'ghl-note-1' } }; export async function logGHLCall(p, o){ globalThis.__O3.calls.ghlCall.push({ p, o }); return { success: true, callId: 'ghl-call-1' } }",
  // The service-role helpers logCall uses, on the in-memory client (the real ones build their own admin client from env).
  "services/supabaseService.ts": "import { supabaseService as __s } from __REAL__; export const supabaseService = { ...__s, async getContactById(id, b){ const r = await globalThis.__O3.sess().from('contacts').select('*').eq('id', id).eq('brokerage_id', b).maybeSingle(); return r.data ?? null }, async logActivity(e){ const m = globalThis.__O3.sess(); const c = (m.tables.contacts || []).find((x) => x.id === e.contact_id); const r = await m.from('activities').insert({ ...e, brokerage_id: e.brokerage_id ?? (c ? c.brokerage_id : null) }).select('id').maybeSingle(); return r.data ?? null } }",
  "lib/workflow-orchestrator/chains/listing-appt-prep.ts": "export async function fireListingAppointmentSetForBooking(){ globalThis.__O3.calls.prep++; return { status: 'skipped' } }",
  "lib/connections/zoom.ts": "export async function ensureZoomMeetingForAppointment(){ globalThis.__O3.calls.zoom++; return { created: false, reason: 'not_connected' } }",
  "lib/ai/models.ts": "export async function generateTextRouted(){ globalThis.__O3.calls.model++; return { text: '{}' } }; export async function generateObjectRouted(){ globalThis.__O3.calls.model++; return { object: {} } }",
  "lib/ai/pipeline.ts": "export async function runPipelineSimple(){ globalThis.__O3.calls.model++; return '{}' }",
  // 157X1: the hand-off is COUNTED and then the REAL sender runs (its claim — draft → 'sending', pinned, read back — is the
  // campaign's at-most-once lock now that the session receipt carries no replay key). Its message edge is the counted
  // dispatchEmail below; only its final-copy phase and its sender lookup are stubbed (next two entries).
  "lib/marketing/email-campaign-sender.ts": "import * as __r from __REAL__; export async function sendCampaignNow(svc, id){ globalThis.__O3.calls.campaignSend.push(id); return __r.sendCampaignNow(svc, id) }",
  "lib/marketing/humanize-final.ts": "export async function resolveTenantBrandForFinal(){ return { brand: null, error: null } }; export async function checkDistributionPublication(){ return { ok: true } }; export async function recordDoorPublication(){ return { ok: true } }",
  "lib/providers/outbound-sender.ts": "export async function resolveOutboundSender(){ return { email: 'campaigns@harbour-realty.com', name: 'Harbour Realty', source: 'platform_env' } }",
  "lib/billing/billing-access.ts": "export async function mayUseFeature(){ return { allowed: true } }; export async function mayUseAndAfford(){ return { allowed: true } }",
  "lib/providers/dispatch.ts": "export async function dispatchEmail(p){ globalThis.__O3.calls.email.push(p); return { success: true, providerKey: 'stub', messageId: 'm-1' } }; export async function dispatchSms(){ return { success: false, providerKey: 'stub_gate', error: 'not in this guard' } }",
  // 157M.1's ONE lead-time policy, COUNTED (the real decision runs — __REAL__ is the real module's URL).
  "lib/home-value/listing-appointment.ts": "import * as __r from __REAL__; export function decideListingAppointmentBooking(i){ globalThis.__O3.calls.policy++; return __r.decideListingAppointmentBooking(i) }",
  "lib/kernel/emit.ts": "export async function emitKernelEvent(){ return { inserted: true } }; export function asWriteResult(){ return { data: null, error: null } }",
}
/** FULL replacements (the real module is NOT loaded): a .tsx action module the email door imports only for its composer. */
const REPLACE: Record<string, string> = {
  "app/actions/ai-content-generation.tsx": "export async function generateEmail(){ throw new Error('the composer is not exercised by this guard') }",
}
const BY_SPEC: Record<string, string> = {
  "server-only": "export {}",
  "next/cache": "export function revalidatePath(){}; export function revalidateTag(){}; export function unstable_noStore(){}; export function unstable_cache(f){ return f }",
  "next/headers": "export async function headers(){ return new Map() }; export async function cookies(){ return { get(){}, getAll(){ return [] }, set(){}, delete(){} } }; export async function draftMode(){ return { isEnabled: false } }",
}
const dataUrl = (code: string) => `data:text/javascript,${encodeURIComponent(code)}`
function aliasPath(rel: string): string | null {
  for (const base of [ROOT, WT]) for (const ext of ["", ".ts", ".tsx", ".js", "/index.ts", "/index.tsx"]) {
    const p = join(base, rel + ext)
    if (existsSync(p) && statSync(p).isFile()) return p
  }
  return null
}
registerHooks({
  resolve(spec: string, ctx: any, next: any) {
    if (BY_SPEC[spec] !== undefined) return { url: dataUrl(BY_SPEC[spec]), shortCircuit: true }
    let r: any
    if (spec.startsWith("@/")) { const p = aliasPath(spec.slice(2)); r = p ? { url: pathToFileURL(p).href, shortCircuit: true } : next(spec, ctx) }
    else r = next(spec, ctx)
    if (String(ctx?.parentURL ?? "").startsWith("data:")) return r
    const rawUrl = String(r.url ?? "")
    const path = decodeURIComponent((rawUrl.startsWith("file://") ? rawUrl.slice("file://".length) : rawUrl).split("?")[0])
    const full = Object.keys(REPLACE).find((k) => path.endsWith("/" + k))
    if (full) return { url: dataUrl(REPLACE[full]), shortCircuit: true }
    const key = Object.keys(STUBS).find((k) => path.endsWith("/" + k))
    if (!key) return r
    const realUrl = JSON.stringify(pathToFileURL(path).href)
    return { url: dataUrl(`export * from ${realUrl}; ${STUBS[key].replace(/__REAL__/g, realUrl)}`), shortCircuit: true }
  },
})
for (const k of ["AI_GATEWAY_API_KEY", "OPENAI_API_KEY", "ANTHROPIC_API_KEY", "GHL_API_KEY", "GHL_LOCATION_ID", "SENDGRID_API_KEY", "TWILIO_AUTH_TOKEN"]) delete process.env[k]

const load = (p: string) => import(pathToFileURL(join(ROOT, p)).href)
function as(seat: string | null): MemClient {
  G.__O3.mem = seedWorld(); G.__O3.seat = seat; G.__O3.conn = null
  G.__O3.calls = { ghlContact: [], ghlNote: [], ghlCall: [], prep: 0, model: 0, campaignSend: [], email: [], zoom: 0, policy: 0 }
  return G.__O3.mem
}
const T = (m: MemClient, t: string): Row[] => m.tables[t] ?? []
const quiet = async (fn: () => Promise<any>): Promise<any> => {
  const w = console.warn, e = console.error, l = console.log
  console.warn = () => {}; console.error = () => {}; console.log = () => {}
  try { return await fn() } finally { console.warn = w; console.error = e; console.log = l }
}
async function drive(fn: () => Promise<any>): Promise<{ r: any; threw: string | null }> {
  try { return { r: await quiet(fn), threw: null } } catch (e) { return { r: undefined, threw: (e as Error)?.message ?? String(e) } }
}
const refused = (x: { r: any; threw: string | null }) => !!x.threw || x.r?.success === false || x.r?.ok === false
const receipts = (m: MemClient, action: string) => T(m, "agent_action_ledger").filter((r) => r.action === action)
async function guarded(label: string, fn: () => Promise<void>) {
  try { await fn() } catch (e) { check(`${label} — the harness ran (absent at base when the module does not exist)`, false, (e as Error)?.message?.slice(0, 300)) }
}
const providerCalls = () => G.__O3.calls.ghlContact.length + G.__O3.calls.ghlNote.length + G.__O3.calls.ghlCall.length
const tenantConn = { apiKey: "tenant-ghl-key", accountId: "tenant-location", config: {}, ownerType: "brokerage", ownerId: B1 }

// ══ §R — THE RETIREMENT RULE ════════════════════════════════════════════════════════════════════════════════════════════
type Verdict = "retired_with_parity" | "held_until_parity" | "RETIRED_WITHOUT_PARITY"
/** PURE — the D25 rule: an old path may be gone only when its unique capability was proven through the survivor. */
function retirementVerdict(oldPresent: boolean, parity: boolean): Verdict {
  if (oldPresent) return "held_until_parity"
  return parity ? "retired_with_parity" : "RETIRED_WITHOUT_PARITY"
}
const parity: Record<string, boolean> = {}
const exportsFn = (file: string, name: string) => new RegExp(`export\\s+async\\s+function\\s+${name}\\s*\\(`).test(stripComments(raw(file)))
/** A tombstone COMMENT in `file` naming `survivor` (path:line), where that line of the survivor's stripped source declares `fn`. */
function tombstoneNamesLiveSurvivor(file: string, survivorFile: string, fn: string): { ok: boolean; detail: string } {
  const text = raw(file)
  const re = new RegExp(`${survivorFile.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}:(\\d+)`, "g")
  const comments = text.split("\n").filter((l) => /^\s*(\/\/|\*)/.test(l)).join("\n")
  const lines = [...comments.matchAll(re)].map((m) => Number(m[1]))
  if (lines.length === 0) return { ok: false, detail: `no tombstone comment in ${file} names ${survivorFile}:<line>` }
  const code = stripComments(raw(survivorFile)).split("\n")
  const hit = lines.find((n) => new RegExp(`function\\s+${fn}\\b`).test(code[n - 1] ?? ""))
  return hit ? { ok: true, detail: `${survivorFile}:${hit}` } : { ok: false, detail: `${survivorFile}:${lines.join(",")} does not declare ${fn}` }
}

// ══ §39 — W157-39 ═══════════════════════════════════════════════════════════════════════════════════════════════════════
async function section39() {
  section("§39 · W157-39 — the contact note reaches the tenant's CRM through the canonical writer (DRIVEN, SIMULATED)")
  await guarded("W157-39", async () => {
    const contacts = await load("app/actions/contacts.ts")
    let m = as(U_AGENT); G.__O3.conn = tenantConn
    let x = await drive(() => contacts.addContactNote(C_A, "Seller wants to list in spring"))
    const notes = T(m, "contact_notes"), rc = receipts(m, "contact.note.crm_sync")
    const pos = (x.r as any)?.success === true && notes.length === 1 && G.__O3.calls.ghlNote.length === 1 && G.__O3.calls.ghlNote[0]?.o?.apiKey === "tenant-ghl-key" && G.__O3.calls.ghlNote[0]?.note === "Seller wants to list in spring" && (x.r as any)?.crmSync?.status === "synced" && rc.length === 1
    parity["W157-39"] = pos
    check("W157-39 POSITIVE: one contact_notes row, the note pushed ONCE to the tenant's own GHL (the tenant key, not the platform's), crmSync=synced, ONE receipt contact.note.crm_sync", pos, { x: x.r ?? x.threw, notes: notes.length, ghlNote: G.__O3.calls.ghlNote.length, rc: rc.length })
    check("W157-39 the receipt names the note (subject contact_note) under the session tenant and the real author", rc[0]?.brokerage_id === B1 && rc[0]?.subject_id === notes[0]?.id && notes[0]?.author_user_id === U_AGENT, { rc: rc[0], note: notes[0] })

    m = as(U_AGENT); G.__O3.conn = tenantConn
    x = await drive(() => contacts.addContactNote(C_A, "Private: divorce pending", true))
    check("W157-39 NEGATIVE (privacy): a PRIVATE note is saved and NEVER leaves the OS — 0 provider calls", (x.r as any)?.success === true && T(m, "contact_notes").length === 1 && providerCalls() === 0 && (x.r as any)?.crmSync?.status === "skipped", { x: x.r ?? x.threw, calls: providerCalls() })

    m = as(U_AGENT); G.__O3.conn = { ...tenantConn, ownerType: "platform", ownerId: "platform" }
    x = await drive(() => contacts.addContactNote(C_A, "Follow up Tuesday"))
    check("W157-39 NEGATIVE (credential): a connection resolved at PLATFORM scope is refused — the note never goes to the product's own GHL location (0 calls)", (x.r as any)?.success === true && providerCalls() === 0 && (x.r as any)?.crmSync?.status === "skipped", { x: x.r ?? x.threw, calls: providerCalls() })

    m = as(U_AGENT); G.__O3.conn = tenantConn
    x = await drive(() => contacts.addContactNote(C_X, "Pinning a note on another tenant's client"))
    check("W157-39 NEGATIVE (tenant): another tenant's contact is refused — no note row, 0 provider calls (merged from the retired path's contact proof)", refused(x) && T(m, "contact_notes").length === 0 && providerCalls() === 0, { x: x.r ?? x.threw, notes: T(m, "contact_notes").length })

    // At most once: a replay of the same note's sync is refused by the ledger key — the push does not run again.
    m = as(U_AGENT); G.__O3.conn = tenantConn
    const sync = await load("lib/crm/sync.ts")
    const input = { brokerageId: B1, actorUserId: U_AGENT, agentId: AG_A, noteId: u("7", 1), note: "Once only", isPrivate: false, contact: { firstName: "Sam", lastName: "Seller", email: "sam@example.test" } }
    const first = await drive(() => sync.syncContactNoteToCRM(input)), second = await drive(() => sync.syncContactNoteToCRM(input))
    check("W157-39 NEGATIVE (replay): the same note's sync twice → ONE push; the second is refused by the receipt's idempotency key", (first.r as any)?.status === "synced" && (second.r as any)?.status !== "synced" && G.__O3.calls.ghlNote.length === 1, { first: first.r ?? first.threw, second: second.r ?? second.threw, pushes: G.__O3.calls.ghlNote.length })

    // BEYOND ONE PROVIDER: a tenant whose OWN CRM is Follow Up Boss (contact sync only in this tree) is told, never silently skipped.
    m = as(U_AGENT); G.__O3.conn = { ...tenantConn, provider: "followupboss" }
    x = await drive(() => contacts.addContactNote(C_A, "Asked about staging"))
    const fub = (x.r as any)?.crmSync
    check("W157-39 NEGATIVE (other CRM): a tenant on Follow Up Boss — the note is saved, 0 provider calls, crmSync=skipped with unsupportedProvider and words that name their CRM", (x.r as any)?.success === true && providerCalls() === 0 && fub?.status === "skipped" && fub?.unsupportedProvider === true && /Follow Up Boss/.test(fub?.reason ?? "") && /does not accept notes from here yet/.test(fub?.reason ?? ""), fub)
    const notice = await load("app/crm/crm-sync-notice.ts")
    const store = new Map<string, string>(); (globalThis as any).window = { sessionStorage: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => { store.set(k, v) } } }
    const shown: string[] = []; const t = { warning: (msg: string) => shown.push(`warn:${msg}`), info: (msg: string) => shown.push(`info:${msg}`) }
    notice.announceCrmSync(fub, t, "note"); notice.announceCrmSync(fub, t, "note")
    notice.announceCrmSync({ status: "failed", reason: "bad key" }, t, "note")
    delete (globalThis as any).window
    check("W157-39 the unsupported-CRM reason is shown to the person ONCE per session (two saves → one notice); a failure is always a warning", shown.filter((x) => x.startsWith("info:")).length === 1 && shown.includes("warn:bad key"), shown)
  })
  // The old path: gone, with a tombstone naming the live survivor line.
  const oldPresent = exportsFn("app/actions/communications.ts", "addContactNote")
  const v = retirementVerdict(oldPresent, parity["W157-39"] === true)
  check(`W157-39 RULE: the redundant path (communications.ts addContactNote) is retired ONLY with the CRM sync proven through the survivor — verdict ${v}`, v === "retired_with_parity", { oldPresent, parity: parity["W157-39"] })
  const tomb = tombstoneNamesLiveSurvivor("app/actions/communications.ts", "app/actions/contacts.ts", "addContactNote")
  check("W157-39 the tombstone in communications.ts names the survivor's live line (app/actions/contacts.ts:<n> declares addContactNote)", tomb.ok, tomb.detail)
  check("W157-39 NEGATIVE CONTROL: had the old path been deleted with the CRM sync NOT proven, the rule fails it", retirementVerdict(false, false) === "RETIRED_WITHOUT_PARITY")
}

// ══ §40 — W157-40 ═══════════════════════════════════════════════════════════════════════════════════════════════════════
type ListingWrites = { stage: boolean; appointmentAt: boolean; eventLinked: boolean; calendarRows: number }
function listingWrites(m: MemClient): ListingWrites {
  const l = T(m, "listings").find((r) => r.id === L_A) ?? {}
  const cal = T(m, "calendar_events")
  return { stage: l.lifecycle_stage === "APPOINTMENT_SET", appointmentAt: !!l.appointment_at, eventLinked: !!l.appointment_event_id && cal.some((c) => c.id === l.appointment_event_id), calendarRows: cal.length }
}
const allWrites = (w: ListingWrites) => w.stage && w.appointmentAt && w.eventLinked
async function section40() {
  section("§40 · W157-40 — the listing scheduler's stage/date writes ride the appointment survivor: create, reschedule, cancel (DRIVEN)")
  const date = isoDays(10).slice(0, 10)
  // POSITIVE CONTROL ON THE OLD DOOR — only while it stands (after the retirement the survivor's own pass is the proof that the
  // probe can see the capability, and the no-listing booking below is the probe's negative control).
  const oldPresent = exportsFn("app/actions/listing-lifecycle.ts", "scheduleListingAppointment")
  if (oldPresent) {
    await guarded("W157-40 old door", async () => {
      const ll = await load("app/actions/listing-lifecycle.ts")
      const m = as(U_AGENT)
      const x = await drive(() => ll.scheduleListingAppointment({ listing_id: L_A, contact_id: C_A, appointment_date: date, appointment_time: "10:00" }))
      const w = listingWrites(m)
      check("W157-40 POSITIVE CONTROL (old door, while it stands): the probe SEES stage → APPOINTMENT_SET, appointment_at and the event link", !x.threw && allWrites(w), { x: x.r ?? x.threw, w })
    })
  } else {
    console.log("  · the old door is retired — its positive control is carried by the survivor's own pass below")
  }
  let created = false, moved = false, released = false
  await guarded("W157-40 survivor", async () => {
    const cal = await load("app/actions/ai-calendar-management.ts")
    const start = new Date(`${date}T10:00:00Z`).toISOString(), end = new Date(new Date(start).getTime() + 3_600_000).toISOString()
    const book = (over: Record<string, unknown> = {}) => cal.createAppointment({ agentId: AG_A, contactId: C_A, listingId: L_A, title: "Listing appointment", startTime: start, endTime: end, type: "listing_appointment", brokerageId: B1, ...over })

    // CREATE
    let m = as(U_AGENT)
    let x = await drive(() => book())
    const w = listingWrites(m), rc = receipts(m, "listing.appointment.schedule")
    const row = T(m, "calendar_events")[0]
    created = !x.threw && (x.r as any)?.success === true && allWrites(w) && rc.length === 1 && row?.agent_user_id === U_AGENT && row?.metadata?.listing_id === L_A
    check("W157-40 POSITIVE (create): the survivor books ONE calendar row naming the agent and the listing, moves the listing to APPOINTMENT_SET, stamps appointment_at and links appointment_event_id, under ONE listing.appointment.schedule receipt", created, { x: x.r ?? x.threw, w, rc: rc.length, row })
    check("W157-40 the survivor asks 157M.1's ONE lead-time policy EXACTLY once per booking", G.__O3.calls.policy === 1, { policy: G.__O3.calls.policy })
    check("W157-40 the prep chain is still started (once)", G.__O3.calls.prep === 1, { prep: G.__O3.calls.prep })

    // RESCHEDULE
    const eventId = row?.id
    const newStart = new Date(`${isoDays(12).slice(0, 10)}T15:00:00Z`).toISOString()
    x = await drive(() => cal.updateAppointment(eventId, { start_time: newStart }))
    const afterMove = T(m, "listings").find((r) => r.id === L_A) ?? {}
    moved = (x.r as any)?.success === true && new Date(afterMove.appointment_at).getTime() === new Date(newStart).getTime() && afterMove.appointment_event_id === eventId
    check("W157-40 POSITIVE (reschedule): moving the appointment moves the listing's appointment_at with it (the link stays)", moved, { x: x.r ?? x.threw, afterMove })

    // CANCEL
    x = await drive(() => cal.cancelAppointment(eventId, "seller postponed"))
    const afterCancel = T(m, "listings").find((r) => r.id === L_A) ?? {}
    released = (x.r as any)?.success === true && afterCancel.appointment_at == null && afterCancel.appointment_event_id == null
    check("W157-40 POSITIVE (cancel): cancelling clears the listing's appointment_at and appointment_event_id — no reader counts or preps a dead meeting", released, { x: x.r ?? x.threw, afterCancel })

    // NEGATIVES
    m = as(U_AGENT)
    x = await drive(() => book({ listingId: L_X }))
    check("W157-40 NEGATIVE (tenant): another tenant's listing is refused BEFORE any write — no calendar row, no listing touched", refused(x) && T(m, "calendar_events").length === 0, x.r ?? x.threw)
    m = as(U_AGENT)
    x = await drive(() => book({ contactId: C_X }))
    check("W157-40 NEGATIVE (tenant): another tenant's contact is refused — no calendar row", refused(x) && T(m, "calendar_events").length === 0, x.r ?? x.threw)
    m = as(U_AGENT)
    const soon = new Date(NOW.getTime() + 2 * 86_400_000).toISOString()
    x = await drive(() => book({ startTime: soon, endTime: new Date(new Date(soon).getTime() + 3_600_000).toISOString() }))
    check("W157-40 NEGATIVE (policy): a booking two days out with no acknowledged exception is refused by the ONE policy — nothing written, the listing untouched", refused(x) && T(m, "calendar_events").length === 0 && T(m, "listings").find((r) => r.id === L_A)?.lifecycle_stage === "LEAD", x.r ?? x.threw)
    m = as(U_AGENT)
    x = await drive(() => book({ listingId: undefined }))
    const stale = listingWrites(m)
    check("W157-40 PROBE NEGATIVE CONTROL: a booking that names no listing leaves the listing untouched — the probe reads it as NOT at parity (it can fail)", (x.r as any)?.success === true && !allWrites(stale), stale)
  })
  const p = created && moved && released
  parity["W157-40"] = p
  console.log(`  · PARITY (measured, this run): create=${created} reschedule=${moved} cancel=${released} — ${p ? "AT PARITY" : "NOT AT PARITY"}`)
  const v = retirementVerdict(oldPresent, p)
  check(`W157-40 RULE: the listing scheduler is retired only with create / reschedule / cancel proven through the survivor — verdict ${v}`, v !== "RETIRED_WITHOUT_PARITY", { oldPresent, parity: p })
  check("W157-40 NEGATIVE (the unique consumer): a retirement whose survivor left the listing stale (the measured no-listing booking) is refused by the rule", retirementVerdict(false, false) === "RETIRED_WITHOUT_PARITY")
  if (!oldPresent) {
    const tomb = tombstoneNamesLiveSurvivor("app/actions/listing-lifecycle.ts", "app/actions/ai-calendar-management.ts", "createAppointment")
    check("W157-40 the tombstone in listing-lifecycle.ts names the survivor's live line (createAppointment)", tomb.ok, tomb.detail)
    const svcTomb = tombstoneNamesLiveSurvivor("lib/application/listing-lifecycle.ts", "app/actions/ai-calendar-management.ts", "createAppointment")
    check("W157-40 the service's tombstone names the survivor's live line", svcTomb.ok, svcTomb.detail)
    check("W157-40 the service and its barrel entry are gone from code", !exportsFn("lib/application/listing-lifecycle.ts", "scheduleListingAppointmentService") && !/\bscheduleListingAppointmentService\b/.test(stripComments(raw("lib/application/index.ts"))))
  }
}

// ══ §C — contingency deadlines ══════════════════════════════════════════════════════════════════════════════════════════
async function sectionC() {
  section("§C · transaction.contingency_cleared retired onto the deadline monitor — contingency deadlines still watched (DRIVEN)")
  await guarded("contingency survivor", async () => {
    const dm = await load("lib/transactions/deadline-monitor.ts")
    const deps = { notify: async () => { G.__O3.calls.prep += 0 }, activity: async () => ({}) }
    let m = as(null)
    const over = await drive(() => dm.raiseMilestoneOverdue(m, { brokerageId: B1, milestoneId: MS_OVER, source: "deadline_monitor", now: NOW }, deps))
    const rc = receipts(m, "transaction.milestone.overdue_notice")
    const pos = (over.r as any)?.decision === "raised" && rc.length === 1 && rc[0]?.detail?.critical === true && T(m, "transaction_milestones").find((r) => r.id === MS_OVER)?.status === "overdue"
    parity["contingency"] = pos
    check("CONTINGENCY POSITIVE: an overdue inspection contingency is raised CRITICAL, marked overdue, ONE receipt", pos, { over: over.r ?? over.threw, rc: rc.map((r) => r.detail) })
    m = as(null)
    const cleared = await drive(() => dm.raiseMilestoneOverdue(m, { brokerageId: B1, milestoneId: MS_CLEARED, source: "deadline_monitor", now: NOW }, deps))
    check("CONTINGENCY NEGATIVE: a CLEARED contingency (milestone completed) is not raised — no receipt", (cleared.r as any)?.decision === "not_overdue" && receipts(m, "transaction.milestone.overdue_notice").length === 0, cleared.r ?? cleared.threw)
    m = as(null)
    const other = await drive(() => dm.raiseMilestoneOverdue(m, { brokerageId: B1, milestoneId: MS_X, source: "deadline_monitor", now: NOW }, deps))
    check("CONTINGENCY NEGATIVE: another tenant's contingency is unreadable from this tenant — nothing marked", (other.r as any)?.decision === "unreadable" && T(m, "transaction_milestones").find((r) => r.id === MS_X)?.status === "pending", other.r ?? other.threw)
  })
  const orch = raw("lib/orchestrator/internal.ts")
  const live = /^\s*["']transaction\.contingency_cleared["']\s*:/m.test(blankComments(orch))
  check("CONTINGENCY RULE: the dormant consumer is gone only with the survivor proven — verdict " + retirementVerdict(live, parity["contingency"] === true), retirementVerdict(live, parity["contingency"] === true) === "retired_with_parity", { live, parity: parity["contingency"] })
  check("CONTINGENCY POSITIVE CONTROL: the key finder sees a live key and not a commented one", /^\s*["']transaction\.contingency_cleared["']\s*:/m.test(blankComments(`const H = {\n  "transaction.contingency_cleared": async () => 1,\n}`)) && !/^\s*["']transaction\.contingency_cleared["']\s*:/m.test(blankComments(`// "transaction.contingency_cleared": x`)))
}

// ══ §K — closing-cost estimate ══════════════════════════════════════════════════════════════════════════════════════════
async function sectionK() {
  section("§K · generateCostBreakdown retired onto the deterministic closing-cost estimate (DRIVEN)")
  await guarded("closing-cost survivor", async () => {
    const est = await load("app/actions/transactions/closing-cost-estimate.ts")
    let m = as(U_AGENT)
    let x = await drive(() => est.saveClosingCostEstimateAction({ transactionId: TX_A, lenderFees: 3200, titleInsurance: 1450.5, inspections: 650 }))
    const rows = T(m, "cost_breakdown_tracking"), rc = receipts(m, "transaction.closing_cost_estimate.save")
    const pos = (x.r as any)?.ok === true && rows.length === 3 && (x.r as any)?.total === 5300.5 && rows.every((r) => r.brokerage_id === B1 && r.transaction_id === TX_A && r.status === "estimated" && r.party === "buyer" && r.cost_category === "buyer_closing") && rc.length === 1 && G.__O3.calls.model === 0
    parity["cost"] = pos
    check("COST POSITIVE: the agent on the deal saves 3 lines; total = 3200 + 1450.50 + 650 = 5300.50 (deterministic); rows on the deal's tenant; ONE receipt; 0 model calls", pos, { x: x.r ?? x.threw, rows: rows.length, rc: rc.length, model: G.__O3.calls.model })
    // Re-run with an ACTUAL recorded on one line: the actual survives, the open estimates are replaced.
    rows[0].actual_amount = 3300; rows[0].status = "confirmed"
    x = await drive(() => est.saveClosingCostEstimateAction({ transactionId: TX_A, lenderFees: 3000 }))
    const after = T(m, "cost_breakdown_tracking")
    check("COST NEGATIVE (recovery): a re-run replaces only OPEN estimates — the recorded actual is never overwritten", (x.r as any)?.ok === true && after.some((r) => r.actual_amount === 3300 && r.status === "confirmed") && after.filter((r) => r.status === "estimated").length === 1, after.map((r) => [r.item_name, r.status, r.actual_amount]))
    m = as(U_AGENT)
    x = await drive(() => est.saveClosingCostEstimateAction({ transactionId: TX_A }))
    check("COST NEGATIVE: no figures → the engine's refusal names what is missing and NOTHING is written (no invented amount)", refused(x) && T(m, "cost_breakdown_tracking").length === 0 && Array.isArray((x.r as any)?.missing), x.r ?? x.threw)
    m = as(U_AGENT)
    x = await drive(() => est.saveClosingCostEstimateAction({ transactionId: TX_X, lenderFees: 1 }))
    check("COST NEGATIVE: another tenant's deal is refused at the deal desk — nothing written", refused(x) && T(m, "cost_breakdown_tracking").length === 0, x.r ?? x.threw)
    m = as(U_AGENT2)
    x = await drive(() => est.saveClosingCostEstimateAction({ transactionId: TX_A, lenderFees: 1 }))
    check("COST NEGATIVE: an agent NOT on the deal (same tenant) is refused — nothing written", refused(x) && T(m, "cost_breakdown_tracking").length === 0, x.r ?? x.threw)
  })
  const oldPresent = exportsFn("app/actions/transactions.ts", "generateCostBreakdown")
  check("COST RULE: the model-authored door is gone only with the deterministic writer proven — verdict " + retirementVerdict(oldPresent, parity["cost"] === true), retirementVerdict(oldPresent, parity["cost"] === true) === "retired_with_parity", { oldPresent, parity: parity["cost"] })
  const tomb = tombstoneNamesLiveSurvivor("app/actions/transactions.ts", "app/actions/transactions/closing-cost-estimate.ts", "saveClosingCostEstimateAction")
  check("COST the tombstone names the survivor's live line", tomb.ok, tomb.detail)
  const form = stripComments(((s: string) => { const i = s.indexOf("MOVED HERE VERBATIM from app/dashboard/transactions/[id]/closing-cost-estimate-form.tsx"); if (i < 0) return raw("app/dashboard/transactions/[id]/closing-cost-estimate-form.tsx"); const j = s.indexOf("MOVED HERE VERBATIM from ", i + 10); return s.slice(i, j < 0 ? undefined : j) })(raw("app/dashboard/transactions/[id]/transaction-detail-client.tsx"))), page = stripComments(raw("app/dashboard/transactions/[id]/transaction-detail-client.tsx"))
  check("COST UI: the deal page renders the estimate control and the control calls the deterministic door", /<ClosingCostEstimateForm\b/.test(page) && /saveClosingCostEstimateAction\(/.test(form))
}

// ══ §D — the four D26 doors ═════════════════════════════════════════════════════════════════════════════════════════════
async function sectionD() {
  section("§D · D26 — the four product doors (DRIVEN, SIMULATED; UI read on stripped source)")
  await guarded("D26-EMAIL", async () => {
    const ec = await load("app/actions/email-campaigns.ts")
    let m = as(U_AGENT)
    let x = await drive(() => ec.sendEmailCampaign(EC_A))
    check("D26-EMAIL POSITIVE: the campaign's author sends it — ONE hand-off to the one sender, ONE receipt email.campaign.send (COMMUNICATION)", (x.r as any)?.success === true && G.__O3.calls.campaignSend.length === 1 && receipts(m, "email.campaign.send").length === 1 && receipts(m, "email.campaign.send")[0]?.risk_class === "COMMUNICATION", { x: x.r ?? x.threw, sends: G.__O3.calls.campaignSend.length })
    const emailsAfterFirst = G.__O3.calls.email.length
    check("157X1 POSITIVE CONTROL: the first send DISPATCHED through the real sender — 2 subscribers, 2 counted messages, the campaign now 'sent'",
      emailsAfterFirst === 2 && T(m, "email_campaigns").find((r) => r.id === EC_A)?.status === "sent", { emails: emailsAfterFirst, status: T(m, "email_campaigns").find((r) => r.id === EC_A)?.status })
    check("157X1 the send receipt carries NO idempotency key (a person's request; the status transition is the lock)",
      receipts(m, "email.campaign.send").length === 1 && !receipts(m, "email.campaign.send")[0]?.idempotency_key, receipts(m, "email.campaign.send").map((r) => r.idempotency_key))
    x = await drive(() => ec.sendEmailCampaign(EC_A))
    check("D26-EMAIL NEGATIVE (replay): pressing Send again does not send again — still ONE hand-off, ZERO further messages (the status refuses it, not a key)",
      refused(x) && G.__O3.calls.campaignSend.length === 1 && G.__O3.calls.email.length === emailsAfterFirst, { x: x.r ?? x.threw, sends: G.__O3.calls.campaignSend.length, emails: G.__O3.calls.email.length })
    // Two clicks RACING: both read the draft before either claims it — only the sender's pinned claim stands between them.
    m = as(U_AGENT)
    const [r1, r2] = await Promise.all([drive(() => ec.sendEmailCampaign(EC_A)), drive(() => ec.sendEmailCampaign(EC_A))])
    const okCount = [r1, r2].filter((r) => (r.r as any)?.success === true).length
    check("157X1 NEGATIVE (two sends racing): the same campaign sent twice at once dispatches ONCE — both requests reach the sender, 2 messages for 2 subscribers, the second refused by the claim",
      okCount === 1 && G.__O3.calls.email.length === 2 && G.__O3.calls.campaignSend.length === 2 && [r1, r2].some((r) => /claimed by another worker|already/i.test(String((r.r as any)?.error ?? ""))), { r1: r1.r ?? r1.threw, r2: r2.r ?? r2.threw, emails: G.__O3.calls.email.length, handoffs: G.__O3.calls.campaignSend.length })
    m = as(U_AGENT)
    x = await drive(() => ec.sendEmailCampaign(EC_B))
    check("D26-EMAIL NEGATIVE (authority): another agent's campaign is refused — 0 sends, no receipt", refused(x) && G.__O3.calls.campaignSend.length === 0 && receipts(m, "email.campaign.send").length === 0, x.r ?? x.threw)
    m = as(U_AGENT)
    x = await drive(() => ec.sendEmailCampaign(EC_X))
    check("D26-EMAIL NEGATIVE (tenant): another tenant's campaign is refused — 0 sends", refused(x) && G.__O3.calls.campaignSend.length === 0, x.r ?? x.threw)
    m = as(U_AGENT)
    x = await drive(() => ec.sendEmailCampaign(EC_SENT))
    check("D26-EMAIL NEGATIVE (state): a sent campaign is never re-sent — 0 sends", refused(x) && G.__O3.calls.campaignSend.length === 0, x.r ?? x.threw)
    m = as(U_BROKER)
    x = await drive(() => ec.sendEmailCampaign(EC_B))
    check("D26-EMAIL POSITIVE (admin): a broker may send a colleague's campaign in their own tenant", (x.r as any)?.success === true && G.__O3.calls.campaignSend.length === 1, x.r ?? x.threw)
    const btn = stripComments(((s: string) => { const i = s.indexOf("MOVED HERE VERBATIM from app/dashboard/marketing/studio/email-campaign-send-button.tsx"); if (i < 0) return raw("app/dashboard/marketing/studio/email-campaign-send-button.tsx"); const j = s.indexOf("MOVED HERE VERBATIM from ", i + 10); return s.slice(i, j < 0 ? undefined : j) })(raw("app/dashboard/marketing/studio/marketing-studio-client.tsx"))), studio = stripComments(raw("app/dashboard/marketing/studio/marketing-studio-client.tsx"))
    check("D26-EMAIL UI: the Studio row renders the send control; the control confirms, calls ONLY sendEmailCampaign, reads success before saying sent", /<EmailCampaignSendButton\b/.test(studio) && /window\.confirm\(/.test(btn) && /sendEmailCampaign\(/.test(btn) && !/dispatchEmail\(|sendCampaignNow\(/.test(btn + studio) && btn.indexOf("if (!result?.success)") < btn.indexOf("onDone("))
  })

  await guarded("D26-SCORE", async () => {
    const sc = await load("lib/sphere/client-engagement-score.ts")
    let m = as(null)
    let x = await drive(() => sc.recalculateClientEngagementScores(m, { now: NOW }))
    const rows = T(m, "client_engagement_scores"), mine = rows.find((r) => r.contact_id === C_A)
    check("D26-SCORE POSITIVE: the nightly pass scores the client — score from 2 sent / 1 replied (round(50*0.6 + 0 + 2*2) = 34), last_interaction = the latest SENT touchpoint (not the run time)",
      (x.r as any)?.updated === 1 && mine?.score === 34 && mine?.touchpoints_count === 2 && String(mine?.last_interaction).slice(0, 10) === isoDays(-3).slice(0, 10) && mine?.brokerage_id === B1, { x: x.r ?? x.threw, mine })
    check("D26-SCORE NEGATIVE (tenant): a touchpoint row whose contact is NOT in that tenant is refused and listed — no score written for it", !rows.some((r) => r.contact_id === C_X) && ((x.r as any)?.failures ?? []).some((f: any) => f.contactId === C_X), (x.r as any)?.failures)
    const again = await drive(() => sc.recalculateClientEngagementScores(m, { now: new Date(NOW.getTime() + 3_600_000) }))
    check("D26-SCORE NEGATIVE (at most once a day): a second pass an hour later recomputes nothing (skippedFresh)", (again.r as any)?.updated === 0 && (again.r as any)?.skippedFresh === 1, again.r ?? again.threw)
    const later = await drive(() => sc.recalculateClientEngagementScores(m, { now: new Date(NOW.getTime() + 21 * 3_600_000) }))
    check("D26-SCORE WINDOW CONTROL: 21 h later (past the 20 h window) the client is scored again", (later.r as any)?.updated === 1, later.r ?? later.threw)
    const lt = await load("app/actions/lifetime-customer-touchpoints.ts")
    m = as(U_AGENT)
    x = await drive(() => lt.calculateEngagementScore(C_X))
    check("D26-SCORE NEGATIVE (door): the Recalculate door refuses another tenant's client in plain words — nothing written", (x.r as any)?.success === false && typeof (x.r as any)?.error === "string" && T(m, "client_engagement_scores").length === 0, x.r ?? x.threw)
    m = as(U_AGENT)
    x = await drive(() => lt.calculateEngagementScore(C_A))
    check("D26-SCORE POSITIVE (door): the Recalculate door scores the session tenant's client with ONE receipt", (x.r as any)?.success === true && T(m, "client_engagement_scores").length === 1 && receipts(m, "lifetime.engagement_score.calculate").length === 1, x.r ?? x.threw)
    // THE PAGE THAT READ A COLUMN NOBODY STORES: a RELOAD (the past-clients reader) shows the referral potential the scorer produced.
    const produced = (x.r as any)?.referralPotentialScore
    const lc = await load("app/actions/lifetime-customers.ts")
    const reload = await drive(() => lc.getLifetimeCustomers({}))
    const shown = ((reload.r as any)?.clients ?? []).find((c: any) => c.id === C_A)?.client_engagement_scores?.[0]?.referral_potential_score
    check(`D26-SCORE RELOAD: the past-clients reader shows the SAME referral potential the scorer produced (${produced} → ${shown}), derived from the stored row — not a column nobody writes`,
      typeof produced === "number" && shown === produced, { produced, shown, reload: (reload.r as any)?.success ?? reload.threw })
    check("D26-SCORE RELOAD NEGATIVE CONTROL: the stored row carries no referral_potential_score column — the number exists only because the reader derives it", !Object.prototype.hasOwnProperty.call(T(m, "client_engagement_scores")[0] ?? {}, "referral_potential_score"))
    const cron = stripComments(raw("app/api/cron/engagement-scores/route.ts")), btn = stripComments(((s: string) => { const i = s.indexOf("MOVED HERE VERBATIM from app/lifetime-customers/recalculate-engagement-button.tsx"); if (i < 0) return raw("app/lifetime-customers/recalculate-engagement-button.tsx"); const j = s.indexOf("MOVED HERE VERBATIM from ", i + 10); return s.slice(i, j < 0 ? undefined : j) })(raw("app/lifetime-customers/page.tsx"))), page = stripComments(raw("app/lifetime-customers/page.tsx"))
    check("D26-SCORE TRIGGER + UI: the scheduled cron runs the pass (and records per-item failures); the past-clients card renders the Recalculate control, which calls the door and reads success", /recalculateClientEngagementScores\(/.test(cron) && /recordCronFailureAction\(/.test(cron) && /<RecalculateEngagementButton\b/.test(page) && /calculateEngagementScore\(/.test(btn) && /if \(!r\.success\)/.test(btn))
  })

  await guarded("D26-DEAL", async () => {
    const tx = await load("app/actions/transactions.ts")
    let m = as(U_AGENT)
    let x = await drive(() => tx.updateTransaction(TX_A, { property_address: "1 Corrected Way", client_name: "Samantha Seller" }))
    const row = T(m, "transactions").find((r) => r.id === TX_A)
    check("D26-DEAL POSITIVE: the agent on the deal corrects address + client name — written, ONE receipt transaction.details.update", (x.r as any)?.success === true && row?.property_address === "1 Corrected Way" && row?.client_name === "Samantha Seller" && receipts(m, "transaction.details.update").length === 1, { x: x.r ?? x.threw, row })
    m = as(U_AGENT2)
    x = await drive(() => tx.updateTransaction(TX_A, { property_address: "Hijacked" }))
    check("D26-DEAL NEGATIVE: an agent NOT on the deal is refused — unchanged", refused(x) && T(m, "transactions").find((r) => r.id === TX_A)?.property_address === "1 Fixture Way", x.r ?? x.threw)
    m = as(U_AGENT)
    x = await drive(() => tx.updateTransaction(TX_A, { property_address: "1 Fixture Way", agent_id: AG_B } as any))
    check("D26-DEAL NEGATIVE: a governed field (agent_id) cannot ride a detail edit — refused, unchanged", refused(x) && T(m, "transactions").find((r) => r.id === TX_A)?.agent_id === AG_A, x.r ?? x.threw)
    const ed = stripComments(((s: string) => { const i = s.indexOf("MOVED HERE VERBATIM from app/dashboard/transactions/[id]/deal-details-editor.tsx"); if (i < 0) return raw("app/dashboard/transactions/[id]/deal-details-editor.tsx"); const j = s.indexOf("MOVED HERE VERBATIM from ", i + 10); return s.slice(i, j < 0 ? undefined : j) })(raw("app/dashboard/transactions/[id]/transaction-detail-client.tsx"))), page = stripComments(raw("app/dashboard/transactions/[id]/transaction-detail-client.tsx")), act = stripComments(raw("app/actions/transactions.ts"))
    const allow = new Set([...(act.match(/DEAL_DETAIL_FIELDS[^=]*=\s*new Set\(\[([^\]]*)\]/)?.[1] ?? "").matchAll(/"(\w+)"/g)].map((mm) => mm[1]))
    const sent = [...(ed.match(/const FIELDS[^=]*=\s*\[([\s\S]*?)\n\]/)?.[1] ?? "").matchAll(/\["(\w+)"/g)].map((mm) => mm[1])
    check(`D26-DEAL UI: the deal header renders the editor; it calls updateTransaction, reads success before "Saved", and sends only fields the door admits (${sent.join(", ")} ⊆ ${[...allow].join(", ")})`,
      /<DealDetailsEditor\b/.test(page) && /updateTransaction\(/.test(ed) && ed.indexOf("if (!result?.success)") < ed.indexOf("setSaved(`") && sent.length > 0 && allow.size > 0 && sent.every((k) => allow.has(k)))
  })

  await guarded("D26-VENDOR", async () => {
    const vp = await load("app/actions/vendor-payments.ts")
    let m = as(U_BROKER)
    let x = await drive(() => vp.submitVendorInvoice(VI_DRAFT))
    check("D26-VENDOR POSITIVE: leadership submits a DRAFT bill — submitted, ONE receipt vendor.invoice.submit (FINANCIAL)", (x.r as any)?.success === true && T(m, "vendor_invoices").find((r) => r.id === VI_DRAFT)?.status === "submitted" && receipts(m, "vendor.invoice.submit").length === 1 && receipts(m, "vendor.invoice.submit")[0]?.risk_class === "FINANCIAL", x.r ?? x.threw)
    m = as(U_BROKER)
    x = await drive(() => vp.submitVendorInvoice(VI_PAID))
    check("D26-VENDOR NEGATIVE (state): a PAID invoice is never pushed back to owed — refused, still paid", refused(x) && T(m, "vendor_invoices").find((r) => r.id === VI_PAID)?.status === "paid", x.r ?? x.threw)
    m = as(U_AGENT2)
    x = await drive(() => vp.submitVendorInvoice(VI_CHARGE))
    check("D26-VENDOR NEGATIVE (authority): an agent who did NOT raise the charge is refused — still draft, no vendor email", refused(x) && T(m, "vendor_invoices").find((r) => r.id === VI_CHARGE)?.status === "draft" && G.__O3.calls.email.length === 0, x.r ?? x.threw)
    m = as(U_AGENT)
    x = await drive(() => vp.submitVendorInvoice(VI_CHARGE))
    check("D26-VENDOR POSITIVE (recovery): the agent who raised a stuck draft CHARGE issues it — submitted, the vendor told ONCE", (x.r as any)?.success === true && T(m, "vendor_invoices").find((r) => r.id === VI_CHARGE)?.status === "submitted" && G.__O3.calls.email.length === 1 && G.__O3.calls.email[0]?.to === "vendor@example.test", { x: x.r ?? x.threw, emails: G.__O3.calls.email.length })
    x = await drive(() => vp.submitVendorInvoice(VI_CHARGE))
    check("D26-VENDOR NEGATIVE (replay): submitting again changes nothing and tells the vendor nothing more", G.__O3.calls.email.length === 1, { x: x.r ?? x.threw, emails: G.__O3.calls.email.length })
    const ch = stripComments(raw("app/dashboard/vendors/vendor-charges-panel.tsx")), bl = stripComments(raw("app/dashboard/vendors/vendor-bills-panel.tsx"))
    check("D26-VENDOR UI: both vendor panels offer the submit control on a draft and read success before saying so", [ch, bl].every((s) => /submitVendorInvoice\(/.test(s) && /status === "draft"/.test(s) && s.indexOf("if (!res.success)", s.indexOf("submitVendorInvoice(")) > 0))
  })
}

// ══ §3 — the two things this lane found and left: the call log's CRM push, and blank property fields ═════════════════════
async function section3() {
  section("§3 · logCall mirrors on the tenant's own credential (DRIVEN); updateTransaction refuses blank / unknown property fields")
  await guarded("logCall", async () => {
    const comms = await load("app/actions/communications.ts")
    const call = { contactId: C_A, direction: "outbound", outcome: "answered", duration: 125, notes: "Discussed price" }
    let m = as(U_AGENT); G.__O3.conn = tenantConn
    let x = await drive(() => comms.logCall(call))
    const acts = T(m, "activities").filter((a) => a.activity_type === "call_outbound"), rc = receipts(m, "contact.call.crm_sync")
    check("CALL POSITIVE: the call is logged locally (one activity) and pushed ONCE to the tenant's own GHL (the tenant key), ONE receipt contact.call.crm_sync",
      (x.r as any)?.success === true && acts.length === 1 && G.__O3.calls.ghlCall.length === 1 && G.__O3.calls.ghlCall[0]?.o?.apiKey === "tenant-ghl-key" && rc.length === 1 && (x.r as any)?.crmSync?.status === "synced", { x: x.r ?? x.threw, acts: acts.length, calls: G.__O3.calls.ghlCall.length, rc: rc.length })
    m = as(U_AGENT); G.__O3.conn = { ...tenantConn, ownerType: "platform", ownerId: "platform" }
    x = await drive(() => comms.logCall(call))
    check("CALL NEGATIVE (credential): a PLATFORM-scope connection is refused — 0 provider calls — and the call is STILL logged here", (x.r as any)?.success === true && providerCalls() === 0 && T(m, "activities").filter((a) => a.activity_type === "call_outbound").length === 1, { x: x.r ?? x.threw, calls: providerCalls() })
    m = as(U_AGENT); G.__O3.conn = null
    x = await drive(() => comms.logCall(call))
    check("CALL NEGATIVE (no CRM): a tenant with no CRM can still log a call (it used to be logged only when the push succeeded) — 0 provider calls", (x.r as any)?.success === true && providerCalls() === 0 && T(m, "activities").filter((a) => a.activity_type === "call_outbound").length === 1, x.r ?? x.threw)
    m = as(U_AGENT); G.__O3.conn = tenantConn
    x = await drive(() => comms.logCall({ ...call, contactId: C_X }))
    check("CALL NEGATIVE (tenant): another tenant's contact is refused — no activity, 0 provider calls", refused(x) && T(m, "activities").length === 0 && providerCalls() === 0, x.r ?? x.threw)
    m = as(U_AGENT); G.__O3.conn = tenantConn
    const sync = await load("lib/crm/sync.ts")
    const input = { brokerageId: B1, actorUserId: U_AGENT, agentId: AG_A, activityId: u("8", 1), contact: { firstName: "Sam", lastName: "Seller", email: "sam@example.test" }, call: { direction: "outbound", outcome: "answered" } }
    const a1 = await drive(() => sync.syncContactCallToCRM(input)), a2 = await drive(() => sync.syncContactCallToCRM(input))
    check("CALL NEGATIVE (replay): the same call's sync twice → ONE push (the receipt's key refuses the replay; an unknown outcome is never re-pushed blind)", (a1.r as any)?.status === "synced" && (a2.r as any)?.status !== "synced" && G.__O3.calls.ghlCall.length === 1, { a1: a1.r ?? a1.threw, a2: a2.r ?? a2.threw })
  })
  const commsSrc = stripComments(raw("app/actions/communications.ts"))
  check("CALL SOURCE: communications.ts no longer calls syncContactToGHL or logGHLCall itself (the platform-credential push is gone)", !/\bsyncContactToGHL\(|\blogGHLCall\(/.test(commsSrc))
  check("CALL SOURCE POSITIVE CONTROL: the finder sees a direct push", /\blogGHLCall\(/.test("await logGHLCall({ contactId })"))

  await guarded("updateTransaction property fields", async () => {
    const tx = await load("app/actions/transactions.ts")
    const addr = () => T(G.__O3.mem, "transactions").find((r) => r.id === TX_A)
    let m = as(U_AGENT)
    for (const [field, value] of [["property_city", "  "], ["property_state", ""], ["property_zip", " "]] as const) {
      const x = await drive(() => tx.updateTransaction(TX_A, { [field]: value }))
      check(`DEAL NEGATIVE: a blank ${field} is refused — the deal is unchanged`, refused(x) && !(field in (addr() ?? {})), x.r ?? x.threw)
    }
    m = as(U_AGENT)
    let x = await drive(() => tx.updateTransaction(TX_A, { property_state: "Atlantis" }))
    check("DEAL NEGATIVE: a state that is not a US state is refused (the state decides forms and settlement roles)", refused(x) && !("property_state" in (addr() ?? {})), x.r ?? x.threw)
    x = await drive(() => tx.updateTransaction(TX_A, { property_zip: "3250" }))
    check("DEAL NEGATIVE: a malformed ZIP is refused", refused(x), x.r ?? x.threw)
    x = await drive(() => tx.updateTransaction(TX_A, { property_state: "florida", property_city: "Destin", property_zip: "32541" }))
    check("DEAL POSITIVE: a real state is stored as its canonical code (florida → FL) with the city and ZIP", (x.r as any)?.success === true && addr()?.property_state === "FL" && addr()?.property_city === "Destin" && addr()?.property_zip === "32541", { x: x.r ?? x.threw, row: addr() })
    void m
  })
}

async function main() {
  console.log(`wave157-o3-guard — tree: ${ROOT === WT ? "this worktree" : ROOT}`)
  await section39()
  await section40()
  await sectionC()
  await sectionK()
  await sectionD()
  await section3()
  section("§R · the rule's own controls")
  check("RULE CONTROL: an old path still present is HELD, never failed (parity pending is legitimate while it stands)", retirementVerdict(true, false) === "held_until_parity")
  check("RULE CONTROL: a retirement with proven parity passes", retirementVerdict(false, true) === "retired_with_parity")
  const fakeTomb = tombstoneNamesLiveSurvivor("app/actions/communications.ts", "app/actions/contacts.ts", "noSuchFunction")
  check("RULE CONTROL: a tombstone naming a line that does not declare the survivor is caught", !fakeTomb.ok)

  console.log(`\n${passed} passed, ${failed} failed`)
  console.log(failed === 0 ? "WAVE157_O3_PASS" : "WAVE157_O3_FAIL")
  console.log("BLIND SPOTS")
  console.log("  · SIMULATED: every driven door runs over the in-memory client (scripts/in-memory-supabase.ts) — RLS, triggers and live CHECKs are not modelled; GHL, the email sender and dispatchEmail are COUNTED STUBS; no provider was reached.")
  console.log("  · W157-40: a listing appointment CANCEL clears the listing's time and link but does NOT move lifecycle_stage back — the stage table has no governed edge out of APPOINTMENT_SET (owner question in the report).")
  console.log("  · The note / call mirror pushes to GoHighLevel only: this tree has no note or activity push for Follow Up Boss, Lofty or HubSpot (contact sync only) — those tenants get a visible skipped reason, shown once per session.")
  console.log("  · The score scheduler's candidates are clients with a SENT lifetime touchpoint (≤ 5000 rows read per run, ≤ 200 scored); a client with referrals but no sent touchpoint is scored only by the Recalculate control.")
  console.log("  · The deal page / Studio / vendor panels are read on stripped source, not rendered.")
  if (failed) { for (const f of fails) console.log(`  ✗ ${f}`); process.exit(1) }
}
main().catch((e) => { console.error(e); process.exit(1) })
