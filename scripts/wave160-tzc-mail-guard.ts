/**
 * WAVE 160 TZC (mail half) — the resolver never pays; ONE paid Lob address check per (record, address), at the mail
 * dispatcher, right before the piece; no verdict defers and never fails an approved campaign.
 * SIMULATED: the real bundle action, campaign drain, orchestrator, dispatcher and action ledger over an in-memory database;
 * Lob (verify and print) is a counting stub. Nothing leaves the process and nothing is billed.
 * W160_ROOT points the same checks at another tree (used to show them red at base).
 */
// OI-W160-15: Lob US verification standardizes and corrects, returns `deliverability` and `deliverability_analysis.dpv_vacant`
// (https://help.lob.com/developer-docs/use-case-guides/visibility-of-address-changes; sample response on docs.lob.com). SIMULATED.
import { createRequire, registerHooks } from "node:module"
import { fileURLToPath, pathToFileURL } from "node:url"
import { existsSync, readFileSync, statSync, unlinkSync, writeFileSync } from "node:fs"
import { dirname, join, resolve } from "node:path"

const ROOT = resolve(process.env.W160_ROOT ?? join(dirname(fileURLToPath(import.meta.url)), ".."))
type Row = Record<string, any>
const G = globalThis as any

let tables: Record<string, Row[]> = {}
function from(table: string) {
  const filters: Array<(r: Row) => boolean> = []
  let payload: Row[] | null = null
  let patch: Row | null = null
  let remove = false
  let columns: string[] | null = null // a plain select list is honoured, so a column the code forgot to ask for is absent
  const run = () => {
    const all = (tables[table] ??= [])
    const hit = () => all.filter((r) => filters.every((f) => f(r)))
    if (payload) {
      // The ledger's one rule the claim depends on: idempotency_key is UNIQUE.
      if (table === "agent_action_ledger" && payload.some((p) => p.idempotency_key && all.some((r) => r.idempotency_key === p.idempotency_key))) return { data: null, error: { code: "23505", message: "duplicate key" } }
      // attempts: the live column's default, which the ledger's guarded re-claim filters on.
      const made = payload.map((r, i) => ({ id: `${table}-${all.length + i}`, updated_at: new Date().toISOString(), ...(table === "agent_action_ledger" ? { attempts: 1 } : {}), created_at: new Date().toISOString(), ...r }))
      all.push(...made)
      return { data: made, error: null }
    }
    const found = hit()
    if (patch) found.forEach((r) => Object.assign(r, patch))
    if (remove) tables[table] = all.filter((r) => !found.includes(r))
    return { data: columns ? found.map((r) => Object.fromEntries(columns!.filter((c) => c in r).map((c) => [c, r[c]]))) : found, error: null }
  }
  const q: any = new Proxy({}, {
    get(_t, k: string) {
      if (k === "then") return (ok: any, no: any) => Promise.resolve().then(run).then(ok, no)
      if (k === "maybeSingle" || k === "single") return async () => { const r = run(); return { ...r, data: r.data?.[0] ?? null } }
      if (k === "select") return (c?: string) => { if (typeof c === "string" && !/[*(:]/.test(c)) columns = c.split(",").map((x) => x.trim()); return q }
      if (k === "insert" || k === "upsert") return (p: any) => { payload = Array.isArray(p) ? p : [p]; return q }
      if (k === "update") return (p: any) => { patch = p; return q }
      if (k === "delete") return () => { remove = true; return q }
      if (k === "eq") return (c: string, v: unknown) => { filters.push((r) => r[c] === v); return q }
      if (k === "in") return (c: string, v: unknown[]) => { filters.push((r) => v.includes(r[c])); return q }
      if (k === "lt") return (c: string, v: string) => { filters.push((r) => String(r[c]) < v); return q }
      if (k === "gte") return (c: string, v: string) => { filters.push((r) => String(r[c]) >= v); return q }
      return () => q
    },
  })
  return q
}
G.__MAIL = { from, rpc: async () => ({ data: null, error: null }), auth: { getUser: async () => ({ data: { user: null }, error: null }) } }
G.__SIM = { checks: 0, pieces: 0, verdict: null as Row | null, optOut: false }
G.__METER = [] as number[]

const real = (rel: string) => pathToFileURL(join(ROOT, rel)).href
const data = (code: string) => `data:text/javascript,${encodeURIComponent(code)}`
const STUBS: Record<string, string> = {
  "server-only": "export {}",
  "@/lib/supabase/service": "export function createServiceClient(){ return globalThis.__MAIL }",
  "@/lib/supabase/server": "export async function createClient(){ return globalThis.__MAIL }",
  "@/lib/external/lob-address-verify": "export const verifyAddressViaLob = async (a) => { globalThis.__SIM.checks++; (globalThis.__SIM.asked ??= []).push(a ?? null); await new Promise((r) => setTimeout(r, 5)); return { data: globalThis.__SIM.verdict, cost: 0.01 } }",
  "@/lib/kernel/providers": "export const resolveProvider = async () => ({ providerKey: 'lob' })",
  "@/lib/kernel/compliance/check-suppression": "export const checkSuppression = async () => ({ suppressed: globalThis.__SIM.optOut, reason: 'opted out of mail' })",
  "@/lib/kernel/deconflict": "export const evaluateDeconflict = async () => ({ allowed: true })",
  "@/lib/providers/content-safety": "export const contentSafetyBackstop = async () => ({ blocked: false })",
  "@/lib/billing/billing-access": "export const mayUseAndAfford = async () => ({ allowed: true }); export const mayUseFeature = async () => ({ allowed: true }); export const BILLING_NOTICE_SOURCES = new Set()",
  "@/lib/vendor-governance/usage-logger": "export const logVendorUsage = async () => {}",
  "@/lib/vendor-governance/meter-vendor": "export const meterVendorSpend = async (m) => { globalThis.__METER.push(m.cost) }",
  "@/lib/outcomes/reconciliation-ledger": "export const recordOutcomeClaim = async () => {}",
  "@/lib/direct-mail/render-letter": "export const renderLetterHtml = async () => ({ success: false, error: 'not rendered in this proof' })",
  "@/lib/direct-mail/render-postcard": "export const renderPostcardBothSides4x6 = async () => ({ success: false }); export const renderPostcardBothSides6x9 = async () => ({ success: false })",
  "@/lib/direct-mail/draft-copy": "export const readSenderVoiceBrief = async () => ({})",
  "@/lib/direct-mail/variant-bandit": "export const pickVariantArm = async () => null; export const recordVariantSend = async () => {}",
  "@/lib/branding/resolve-brand-context": "export const resolveBrandLogo = async () => 'logo.png'; export const resolveBrandContext = async () => ({ visual: { logoUrl: 'logo.png' }, display: {}, fairHousing: {} })",
  "@/lib/marketing/tracked-qr": "export const mintTrackedQr = async () => null",
  "@/lib/platform/acting-context": "export const resolveWriteContext = async () => ({ ok: true, brokerageId: 'b1', agentId: null, userId: 'u1' }); export const decideClaimedTenant = () => ({ ok: true })",
  "next/cache": "export const revalidatePath = () => {}",
  "@/lib/auth/require-caller": "export const getStaffAgentContext = async () => ({ isAuthenticated: true, userId: 'u1', brokerageId: 'b1' }); export const requireStaffCallerTenant = async () => ({ ok: true, brokerageId: 'b1' }); export const requireCaller = async () => ({ ok: true }); export const requireCallerTenant = async () => ({ ok: true, brokerageId: 'b1' })",
  "@/lib/identity/get-agent-context": "export const getAgentContext = async () => ({ isAuthenticated: true, userId: 'u1', brokerageId: 'b1' })",
  "@/lib/kernel/notification-engine": "export const processKernelEvent = async () => {}",
  "@/lib/kernel/marketing": "export const createDirectMailCampaign = async () => ({})",
  "@/lib/validations": "export const isValidUUID = () => true",
  "@/lib/direct-mail/orchestrate-bundle-send": "export const orchestrateBundleSend = async () => ({ success: true, channelOutcomes: [{ channel: 'email', success: true }] })",
}
const SENDER = "{ name: 'Sim Realty', line1: '5 Office Rd', city: 'Paducah', state: 'KY', zip: '42001', source: 'brokerage_of_record', verification: { method: 'lob_cass', deliverability: 'deliverable', verifiedAt: '2026-12-01' } }"
STUBS["@/lib/direct-mail/piece-type"] = `export * from ${JSON.stringify(real("lib/direct-mail/piece-type.ts"))}; export const resolveTenantSenderAddress = async () => ({ address: ${SENDER}, refusal: null }); export const readMailBrandFacts = async () => ({ facts: {} }); export const buildMailMergeVariables = () => ({ mergeVars: {}, oversize: false, missing: [] }); export const mailTemplateProvenance = () => ({})`
STUBS["@/lib/direct-mail/piece-type"] = STUBS["@/lib/direct-mail/piece-type"].replace("readMailBrandFacts = async () => ({ facts: {} })", `readMailBrandFacts = async () => ({ facts: { returnAddress: ${SENDER} }, provenance: {} })`)
const file = (base: string) => [base, `${base}.ts`, `${base}.tsx`, `${base}/index.ts`].find((p) => existsSync(p) && !statSync(p).isDirectory())
registerHooks({
  resolve(spec: string, ctx: any, next: any) {
    if (STUBS[spec] !== undefined) return { url: data(STUBS[spec]), shortCircuit: true }
    if (spec.startsWith("@/")) { const p = file(join(ROOT, spec.slice(2))); if (p) return { url: pathToFileURL(p).href, shortCircuit: true } }
    return next(spec, ctx)
  },
})
// The dispatcher takes the Lob SDK through createRequire: the simulated one sits in the require cache.
const req = createRequire(join(ROOT, "package.json"))
const lobPath = req.resolve("lob")
const piece = async (args?: Row) => { G.__SIM.to = args?.to; G.__SIM.pieces++; return { id: `ltr_sim${G.__SIM.pieces}` } }
req.cache[lobPath] = { id: lobPath, filename: lobPath, loaded: true, exports: () => ({ letters: { create: piece }, postcards: { create: piece }, selfMailers: { create: piece } }) } as any
process.env.LOB_API_KEY = "sim_key_not_real"
const TEMPLATE = "LOB_LETTER_TEMPLATE_ID"

let passed = 0, failed = 0
async function check(name: string, fn: () => unknown | Promise<unknown>) {
  let ok = false, why = ""
  try { const r = await fn(); ok = r === true; if (!ok && r !== false) why = JSON.stringify(r)?.slice(0, 400) ?? "" } catch (e) { why = (e instanceof Error ? e.message : String(e)).slice(0, 200) }
  if (ok) passed++; else failed++
  console.log(`  ${ok ? "PASS" : "FAIL"}  ${name}${why ? ` — ${why}` : ""}`)
}
const load = (rel: string) => import(real(rel))
const quiet = <T>(fn: () => Promise<T>): Promise<T> => { const { log, warn, error } = console; console.log = console.warn = console.error = () => {}; return Promise.resolve().then(fn).finally(() => Object.assign(console, { log, warn, error })) }

const DELIVERABLE = { verified: true, deliverability: "deliverable", standardized: {} }
const UNDELIVERABLE = { verified: false, deliverability: "undeliverable", standardized: {} }
// A contact converted from a lead with a provider's flag: verified, never ruled by Lob.
const person = (): Row => ({ id: "c1", brokerage_id: "b1", first_name: "Sim", last_name: "Person", mailing_address: "1 River St", mailing_city: "Paducah", mailing_state: "KY", mailing_zip: "42001", mailing_address_verified: true, mailing_address_source: "enrichment" })
const campaign = (id: string): Row => ({ id, brokerage_id: "b1", contact_id: "c1", lead_id: null, piece_type: "letter", approval_status: "approved", status: "planning", lob_order_id: null, approved_at: new Date().toISOString(), created_at: new Date().toISOString() })
function seed(verdict: Row | null, over: Row = {}) {
  tables = { contacts: [{ ...person(), ...over }], direct_mail_campaigns: [campaign("m1")], brokerages: [{ id: "b1" }] }
  G.__SIM = { checks: 0, pieces: 0, verdict, optOut: false }
  process.env[TEMPLATE] = "tmpl_sim_letter"
}
const cmp = (id = "m1") => tables.direct_mail_campaigns.find((r) => r.id === id)!
const counts = () => `${G.__SIM.checks} checks, ${G.__SIM.pieces} pieces`

async function main() {
  const { runDirectMailCampaignDrain } = await load("lib/direct-mail/campaign-drain.ts")
  const drain = () => quiet(() => runDirectMailCampaignDrain(G.__MAIL, { brokerageId: "b1" })) as Promise<Row>
  const next = () => { tables.direct_mail_campaigns.push(campaign(`m${tables.direct_mail_campaigns.length + 1}`)); return drain() }

  const dispatch = await load("lib/providers/dispatch.ts")
  console.log("\nG. a real send, the Lob stub counting")
  const bundle = await load("app/actions/campaign-bundle-dispatch.ts")
  await check("an email-only bundle to a contact with an unchecked address: 0 checks", async () => {
    seed(DELIVERABLE, { mailing_address_verified: false, mailing_address_source: null })
    const r = await quiet(() => bundle.sendCampaignBundleToContactAction({ bundleId: "bun", contactId: "c1" })) as Row
    // reached the orchestrator (its email outcome is returned) without buying anything
    return (r.channelOutcomes?.[0]?.channel === "email" && G.__SIM.checks === 0) || { r, sim: counts() }
  })
  await check("a mail opt-out: 0 checks, 0 pieces", async () => { seed(DELIVERABLE); G.__SIM.optOut = true; await drain(); return (counts() === "0 checks, 0 pieces" && cmp().status === "failed") || [counts(), cmp().status] })
  await check("no print template: 0 checks, 0 pieces", async () => { seed(DELIVERABLE); delete process.env[TEMPLATE]; await drain(); return counts() === "0 checks, 0 pieces" || counts() })
  await check("a converted provider-flagged contact: 1 check, stamped lob_cass, mailed", async () => {
    seed(DELIVERABLE); await drain()
    return (counts() === "1 checks, 1 pieces" && tables.contacts[0].mailing_address_source === "lob_cass" && cmp().status === "mailed") || [counts(), tables.contacts[0].mailing_address_source, cmp()]
  })
  await check("the next send to that contact: 0 more checks", async () => { await next(); return counts() === "1 checks, 2 pieces" || counts() })
  // RULE MOVED BY THE OWNER (OI-W160-15, 2026-12-30): was "campaign failed"; now it stays approved while the address is repaired.
  await check("undeliverable: 1 check, nothing mailed, unverified, held for repair", async () => {
    seed(UNDELIVERABLE, { mailing_address_verified: false, mailing_address_source: null }); await drain()
    return (counts() === "1 checks, 0 pieces" && tables.contacts[0].mailing_address_verified === false && cmp().status === "planning") || [counts(), cmp().status]
  })
  await check("the next send to it: held, 0 more checks", async () => { await next(); return (counts() === "1 checks, 0 pieces" && cmp("m2").status === "planning") || [counts(), cmp("m2").status] })

  console.log("\nH. no verdict defers")
  const deferred = async () => {
    seed(null); const r = await drain()
    const c = tables.contacts[0]
    return (r.waitingOnAddressCheck === 1 && r.failed === 0 && cmp().status === "planning" && G.__SIM.pieces === 0 && c.mailing_address_source === "enrichment"
      && (tables.self_heal_events ?? []).some((e) => e.subject === "mail_address_check:m1" && /Waiting on address check/.test(e.detail.reason))
      && (tables.direct_mail_recipients ?? []).length === 0) || { r, status: cmp().status, sim: counts(), events: tables.self_heal_events, rec: tables.direct_mail_recipients }
  }
  await check("a transient Lob failure: held as planning, waiting state shown, nothing stamped or mailed", deferred)
  await check("a later run asks again and mails", async () => { G.__SIM.verdict = DELIVERABLE; await drain(); return (cmp().status === "mailed" && counts() === "2 checks, 1 pieces") || [cmp().status, counts()] })
  await check("retries are bounded at 5, then it rests, still approved", async () => {
    seed(null); for (let i = 0; i < 8; i++) await drain()
    return (G.__SIM.checks === 5 && cmp().status === "planning" && cmp().approval_status === "approved") || [counts(), cmp().status]
  })
  await check("a missing Lob key defers too", async () => {
    seed(DELIVERABLE); delete process.env.LOB_API_KEY
    try { const r = await drain(); return (r.waitingOnAddressCheck === 1 && cmp().status === "planning" && counts() === "0 checks, 0 pieces") || [r, cmp().status] } finally { process.env.LOB_API_KEY = "sim_key_not_real" }
  })

  console.log("\nJ. a claim left by a dead process is taken over after its lease")
  // The claim a killed send leaves behind: the address row, still 'proposed', aged by hand.
  const orphan = async (ageMs: number) => {
    seed(null); await drain()
    const row = tables.agent_action_ledger.find((r) => r.action === "data.mailing_address.verify")!
    Object.assign(row, { status: "proposed", outcome: null, updated_at: new Date(Date.now() - ageMs).toISOString() })
    G.__SIM = { checks: 0, pieces: 0, verdict: DELIVERABLE, optOut: false }
    return row
  }
  await check("a claim one minute old is left alone: deferred, 0 checks", async () => { await orphan(60_000); const r = await drain(); return (r.waitingOnAddressCheck === 1 && counts() === "0 checks, 0 pieces") || [r, counts()] })
  await check("a claim ten minutes old is taken over: 1 check, mailed", async () => { await orphan(600_000); await drain(); return (cmp().status === "mailed" && counts() === "1 checks, 1 pieces") || [cmp().status, counts()] })
  await check("two takers at once: one wins, 1 check", async () => {
    await orphan(600_000)
    const d = await load("lib/providers/dispatch.ts")
    const send = (templateId: string) => d.dispatchDirectMail({ brokerageId: "b1", contactId: "c1", recipientName: "Sim Person", mailingAddress: "1 River St", city: "Paducah", state: "KY", zip: "42001", templateId, pieceType: "letter" }) as Promise<Row>
    await quiet(() => Promise.all([send("tmpl_a"), send("tmpl_b")]))
    return counts() === "1 checks, 1 pieces" || counts()
  })

  console.log("\nK. the wait shows on the campaign card")
  const actions = await load("app/actions/direct-mail.ts")
  const card = async () => {
    const list = await quiet(() => actions.getMailCampaigns("b1")) as Row
    const React = await import("react")
    const { renderToStaticMarkup } = await import("react-dom/server")
    const { CampaignsTab } = await load("app/dashboard/campaigns/mail/components/campaigns-tab.tsx")
    return renderToStaticMarkup(React.createElement(CampaignsTab, { campaigns: list.campaigns.map((c: Row) => ({ quantity: 1, campaign_name: "Sim", ...c })), loading: false, onRefresh: () => {}, selectedCampaignId: null, onSelectCampaign: () => {}, brokerageId: "b1" } as any))
  }
  await check("a drain-held campaign's card reads Waiting on address check and the next retry time", async () => {
    seed(null); await drain()
    const html = await card()
    return /Waiting on address check — next retry [A-Z][a-z]{2} \d{1,2}, 8:12 AM UTC/.test(html) || html.replace(/<[^>]+>/g, " ").slice(0, 300)
  })
  await check("CONTROL once mailed the card says nothing of it", async () => { G.__SIM.verdict = DELIVERABLE; await drain(); return !(await card()).includes("Waiting on address check") })
  await check("Send on a campaign with no verdict: held words, recipient still pending, card offers the retry", async () => {
    seed(null)
    Object.assign(cmp(), { status: "approved" })
    tables.direct_mail_recipients = [{ id: "r1", brokerage_id: "b1", campaign_id: "m1", contact_id: "c1", first_name: "Sim", last_name: "Person", address_line1: "1 River St", city: "Paducah", state: "KY", zip: "42001", delivery_status: "pending" }]
    const send = () => quiet(() => actions.sendCampaign({ campaignId: "m1", actorUserId: "u1", brokerageId: "b1" })) as Promise<Row>
    const r = await send()
    const held = /Waiting on address check.*press Send to retry/.test(r.error ?? "") && tables.direct_mail_recipients[0].delivery_status === "pending" && cmp().status === "approved" && (await card()).includes("Waiting on address check — press Send to retry")
    G.__SIM.verdict = DELIVERABLE
    const again = await send()
    return (held && again.success === true && tables.direct_mail_recipients[0].delivery_status === "mailed" && cmp().status === "mailed") || { r, again, held, rec: tables.direct_mail_recipients }
  })

  console.log("\nL. a held single send is re-tried, not lost (chosen: the recovery pass re-enters it)")
  const { recoverOutcomeUnknownSends } = await load("lib/outcomes/reconciliation-ledger.ts")
  const single = () => quiet(() => dispatch.dispatchDirectMail({ brokerageId: "b1", contactId: "c1", recipientName: "Sim Person", mailingAddress: "1 River St", city: "Paducah", state: "KY", zip: "42001", templateId: "tmpl_note", pieceType: "letter", systemSource: "pre_listing_kit", metadata: { retry_precondition: { kind: "pre_listing_kit", bookingId: "ev1", contactId: "c1" } } })) as Promise<Row>
  const booked = () => { tables.calendar_events = [{ id: "ev1", brokerage_id: "b1", status: "scheduled", metadata: {} }] }
  const pass = (minutes: number) => quiet(() => recoverOutcomeUnknownSends("b1", G.__MAIL, { now: new Date(Date.now() + minutes * 60_000) })) as Promise<Row>
  await check("its status reads Waiting on address check with the next try time", async () => { seed(null); booked(); const r = await single(); return (r.deferred === true && /^Waiting on address check — .*around \d\d:\d\d UTC\.$/.test(r.error)) || r })
  await check("not re-sent before it is due", async () => { G.__SIM.verdict = DELIVERABLE; const r = await pass(5); return (r.retried === 0 && G.__SIM.pieces === 0) || [r, counts()] })
  await check("due: re-sent with its own key, checked and mailed once", async () => { const r = await pass(31); await pass(120); return (r.retried === 1 && counts() === "2 checks, 1 pieces") || [r, counts()] })
  await check("still no verdict after the bound: handed to a person, not retried again", async () => {
    seed(null); booked(); await single()
    for (let i = 1; i <= 8; i++) await pass(i * 600)
    const asked = G.__SIM.checks
    await pass(6000)
    return (asked > 1 && asked <= 5 && G.__SIM.checks === asked && G.__SIM.pieces === 0 && (tables.self_heal_events ?? []).some((e) => /Waiting on address check/.test(e.detail?.reason ?? ""))) || [counts(), tables.self_heal_events]
  })

  const heldReason = () => (tables.self_heal_events ?? []).filter((e) => e.domain === "data_flow" && e.outcome === "escalated" && String(e.subject).startsWith("mail_held:")).map((e) => e.detail.reason)
  const changedMeanwhile = async (change: () => void, send: () => Promise<unknown>) => {
    seed(null); booked(); await send(); change()
    G.__SIM = { checks: 0, pieces: 0, verdict: DELIVERABLE, optOut: false }
    await pass(31); await pass(600)
    return heldReason()
  }
  await check("appointment cancelled between defer and retry: 0 mailed, 0 paid checks, one card saying why", async () => {
    const why = await changedMeanwhile(() => { tables.calendar_events[0].status = "cancelled" }, single)
    return (counts() === "0 checks, 0 pieces" && why.length === 1 && /appointment cancelled/.test(why[0])) || [counts(), why]
  })
  await check("CONTROL the same pass with the appointment standing mails once", async () => { await changedMeanwhile(() => {}, single); return counts() === "1 checks, 1 pieces" || counts() })
  const bundleSend = async () => {
    const { orchestratePresetSend } = await load("lib/direct-mail/orchestrate-preset-send.ts")
    tables.campaign_bundles = [{ id: "bun1", brokerage_id: "b1", is_active: true }]
    tables.direct_mail_presets = [{ id: "p1", brokerage_id: "b1", is_active: true, piece_type: "letter", name: "Sim", locked_letter_body: "Hello." }]
    return quiet(() => orchestratePresetSend({ brokerageId: "b1", presetId: "p1", contactId: "c1", recipientName: "Sim Person", mailingAddress: "1 River St", city: "Paducah", state: "KY", zip: "42001", systemSource: "bundle:Sim", retryPrecondition: { kind: "campaign_bundle", bundleId: "bun1", presetId: "p1" } }))
  }
  await check("bundle turned off between defer and retry: 0 mailed, 0 paid checks, one card saying why", async () => {
    const why = await changedMeanwhile(() => { tables.campaign_bundles[0].is_active = false }, bundleSend)
    return (counts() === "0 checks, 0 pieces" && why.length === 1 && /bundle was turned off/.test(why[0])) || [counts(), why]
  })
  await check("CONTROL with the bundle still on it mails once", async () => { await changedMeanwhile(() => {}, bundleSend); return counts() === "1 checks, 1 pieces" || counts() })
  await check("a send that persisted no precondition is never replayed: held for a person", async () => {
    const why = await changedMeanwhile(() => {}, () => quiet(() => dispatch.dispatchDirectMail({ brokerageId: "b1", contactId: "c1", recipientName: "Sim Person", mailingAddress: "1 River St", city: "Paducah", state: "KY", zip: "42001", templateId: "tmpl_note", pieceType: "letter", systemSource: "thank_you_note" })) as Promise<Row>)
    return (counts() === "0 checks, 0 pieces" && why.length === 1 && /not re-sent automatically/.test(why[0])) || [counts(), why]
  })
  await check("the bundle click and the pre-listing chain persist their preconditions", () => /clickedBundleId: args\.bundleId/.test(readFileSync(join(ROOT, "lib/direct-mail/orchestrate-bundle-send.ts"), "utf8")) && /retryPrecondition:  \{ kind: "pre_listing_kit"/.test(readFileSync(join(ROOT, "lib/workflow-orchestrator/chains/listing-appt-prep.ts"), "utf8")))

  console.log("\nN. ten weekly runs past the bound")
  const week = () => {
    const back = (v: string) => new Date(Date.parse(v) - 7 * 86_400_000).toISOString()
    for (const rows of Object.values(tables)) for (const r of rows) for (const k of ["created_at", "updated_at", "approved_at"]) if (r[k]) r[k] = back(r[k])
  }
  const tenWeeks = async (run: typeof runDirectMailCampaignDrain) => {
    seed(null)
    for (let i = 0; i < 10; i++) { await quiet(() => run(G.__MAIL, { brokerageId: "b1" })); week() }
    return `${G.__SIM.checks} checks, ${(tables.self_heal_events ?? []).filter((e) => e.outcome === "escalated").length} escalations`
  }
  await check("exactly 5 paid checks and exactly one escalation", async () => { const r = await tenWeeks(runDirectMailCampaignDrain); return r === "5 checks, 1 escalations" || r })
  await check("CONTROL the old 30-day window, re-stated, asks a 6th time", async () => {
    const src = readFileSync(join(ROOT, "lib/direct-mail/campaign-drain.ts"), "utf8")
    const bad = src.replace('.gte("created_at", row.approved_at ?? "1970-01-01T00:00:00Z")', () => '.gte("created_at", new Date(Date.now() - 30 * 86_400_000).toISOString())')
    if (bad === src) throw new Error("mutation anchor not found")
    const path = join(ROOT, "lib/direct-mail/__tzc_drain_mutant.ts")
    writeFileSync(path, bad)
    try { const r = await tenWeeks((await import(pathToFileURL(path).href)).runDirectMailCampaignDrain); return Number(r.split(" ")[0]) > 5 || r } finally { unlinkSync(path) }
  })

  console.log("\nQ. RULE MOVED BY THE OWNER (OI-W160-15, 2026-12-30): an address that will not check out is repaired, not waited on")
  const BAD = UNDELIVERABLE
  const VACANT = { ...DELIVERABLE, raw: { deliverability_analysis: { dpv_vacant: "Y" } } }
  const lookups = () => (tables.lead_enrichment_queue ?? []).filter((r) => r.trigger_type === "mail_address_undeliverable").length
  const items = () => (tables.self_heal_events ?? []).filter((e) => e.outcome === "escalated").length
  const tally = () => `${G.__SIM.checks} checks, ${lookups()} lookups, ${G.__SIM.pieces} pieces, ${items()} items`
  // The columns the drain REALLY selects (ENTITY_COLUMNS): the prior row is projected to them, never handed over whole.
  const drainColumns = readFileSync(join(ROOT, "lib/lead-pipeline/enrichment-orchestrator.ts"), "utf8").match(/\n  contact: '([^']+)'/)![1].split(",").map((k) => k.trim())
  const repullDone = async (street: string | null) => {
    const { unverifyChangedMailing } = await load("lib/providers/mailing-cass-gate.ts")
    const c = tables.contacts[0]
    const prior = Object.fromEntries(drainColumns.filter((k) => k in c).map((k) => [k, c[k]]))
    Object.assign(c, unverifyChangedMailing(prior, { mailing_address: street ?? c.mailing_address, mailing_city: c.mailing_city, mailing_state: c.mailing_state, mailing_zip: c.mailing_zip, mailing_address_verified: true, mailing_address_source: "enrichment" }))
    for (const q of tables.lead_enrichment_queue ?? []) q.status = "completed"
  }
  for (const [label, verdict] of [["undeliverable", BAD], ["vacant", VACANT]] as const) {
    await check(`${label}, re-pull finds a new address: 2 checks, 1 lookup, mailed once`, async () => {
      seed(verdict); await drain()
      if (tally() !== "1 checks, 1 lookups, 0 pieces, 0 items" || cmp().status !== "planning") return [tally(), cmp().status]
      await repullDone("9 New St"); G.__SIM.verdict = DELIVERABLE; await drain()
      return (tally() === "2 checks, 1 lookups, 1 pieces, 0 items" && cmp().status === "mailed") || [tally(), cmp().status]
    })
    await check(`${label}, re-pull returns the same address, ten weekly runs: 0 more checks, 1 item, not mailed`, async () => {
      seed(verdict); await drain(); await repullDone(null)
      for (let i = 0; i < 10; i++) { week(); await drain() }
      return (tally() === "1 checks, 1 lookups, 0 pieces, 1 items" && cmp().status === "planning") || [tally(), cmp().status, tables.self_heal_events]
    })
  }
  await check("CONTROL a deliverable verdict with dpv_vacant N is not blocked", async () => {
    seed({ ...DELIVERABLE, raw: { deliverability_analysis: { dpv_vacant: "N" } } }); await drain()
    return tally() === "1 checks, 0 lookups, 1 pieces, 0 items" || tally()
  })
  await check("a second undeliverable inside the window buys no second lookup", async () => {
    seed(BAD); await drain(); await repullDone("9 New St")
    for (let i = 0; i < 4; i++) await drain()
    return tally() === "2 checks, 1 lookups, 0 pieces, 1 items" || [tally(), tables.self_heal_events]
  })
  const refusal = async (p: Row, history: Row) => (await load("lib/enrichment/identifier-guard.ts")).enrichmentRepurchaseRefusal(history, p) as Row | null
  const boughtYesterday = { kind: "read", live: false, bought: [{ id: "x" }], lastBoughtAt: Date.now() - 86_400_000, mailRepairAt: null }
  await check("the guard admits the mail trigger with a verdict, re-buying inside the window", async () => (await refusal({ triggerType: "mail_address_undeliverable", lobRuledAddressHeld: true }, boughtYesterday)) === null)
  await check("CONTROL without the trigger (any automatic refresh) the same re-buy is refused", async () => (await refusal({ triggerType: "consent_recovery", lobRuledAddressHeld: true }, boughtYesterday))?.reason === "already_enriched")
  await check("no verdict on the address held, or an unreadable history, refuses", async () => (await refusal({ triggerType: "mail_address_undeliverable" }, boughtYesterday))?.reason === "error" && (await refusal({ triggerType: "mail_address_undeliverable", lobRuledAddressHeld: true }, { kind: "unreadable", error: "x" }))?.reason === "error")
  await check("Lob's corrected address is printed and written back to the contact (unit kept)", async () => {
    seed({ ...DELIVERABLE, standardized: { primary_line: "1 RIVER ST", secondary_line: "APT 2", city: "PADUCAH", state: "KY", zip_code: "42003" } }); await drain()
    return (G.__SIM.to?.address_line1 === "1 RIVER ST APT 2" && G.__SIM.to?.address_zip === "42003" && tables.contacts[0].mailing_zip === "42003" && tally() === "1 checks, 0 lookups, 1 pieces, 0 items") || [G.__SIM.to, tables.contacts[0], tally()]
  })
  await check("the same for a LEAD: printed and written back", async () => {
    seed({ ...DELIVERABLE, standardized: { primary_line: "7 OAK ST", city: "PADUCAH", state: "KY", zip_code: "42003" } })
    Object.assign(cmp(), { contact_id: null, lead_id: "l1" })
    tables.leads = [{ id: "l1", brokerage_id: "b1", first_name: "Sim", last_name: "Person", mailing_address: "7 Oak Street", mailing_city: "Paducah", mailing_state: "KY", mailing_zip: "42001", mailing_address_verified: true, mailing_address_source: "enrichment" }]
    await drain()
    return (G.__SIM.to?.address_line1 === "7 OAK ST" && tables.leads[0].mailing_zip === "42003" && tables.leads[0].mailing_address_source === "lob_cass") || [G.__SIM.to, tables.leads[0], tally()]
  })
  await check("a LEAD ruled undeliverable is repaired too: 1 lookup, then the new address gets one check and mails", async () => {
    seed(BAD); Object.assign(cmp(), { contact_id: null, lead_id: "l1" })
    tables.leads = [{ id: "l1", brokerage_id: "b1", first_name: "Sim", last_name: "Person", mailing_address: "7 Oak Street", mailing_city: "Paducah", mailing_state: "KY", mailing_zip: "42001", mailing_address_verified: true, mailing_address_source: "enrichment" }]
    await drain()
    const first = tally()
    // the re-pull's write: a new address, no provider verdict
    Object.assign(tables.leads[0], { mailing_address: "9 New St", mailing_address_verified: false, mailing_address_source: "enrichment" })
    for (const q of tables.lead_enrichment_queue) q.status = "completed"
    G.__SIM.verdict = DELIVERABLE; await drain()
    return (first === "1 checks, 1 lookups, 0 pieces, 0 items" && tally() === "2 checks, 1 lookups, 1 pieces, 0 items") || [first, tally(), tables.leads[0], cmp().status]
  })
  await check("a returned piece asks for the same one lookup", async () => {
    seed(null)
    const { applyReturnedMailHandling } = await load("lib/direct-mail/piece-type.ts")
    await quiet(() => applyReturnedMailHandling(G.__MAIL, { brokerageId: "b1", recipient: { id: "r1", campaign_id: "m1", contact_id: "c1", address_line1: "1 River St", zip: "42001" } }))
    return lookups() === 1 || [lookups(), tables.contacts[0]]
  })
  await check("an exhausted card links to the record's own actions, no Send wording", async () => {
    seed(null); for (let i = 0; i < 6; i++) await drain()
    const html = await card()
    return (html.includes("/crm/contacts/c1") && html.includes("no more automatic tries") && !html.includes("press Send")) || html.replace(/<[^>]+>/g, " ").slice(0, 300)
  })
  await check("a single send held for repair re-sends to the record's new address", async () => {
    seed(BAD); booked()
    const r = await single()
    await repullDone("9 New St"); G.__SIM.verdict = DELIVERABLE; await pass(31)
    return (r.deferred === true && G.__SIM.to?.address_line1 === "9 New St" && tally() === "2 checks, 1 lookups, 1 pieces, 0 items") || [r, G.__SIM.to, tally()]
  })
  await check("after the person verifies on the record, the next run mails with no further check", async () => {
    seed(null); for (let i = 0; i < 6; i++) await drain()
    Object.assign(tables.contacts[0], { mailing_address_verified: true, mailing_address_source: "lob_cass" })
    const before = G.__SIM.checks; await next()
    return (cmp().status === "mailed" && G.__SIM.checks === before) || [cmp().status, tally()]
  })

  console.log("\nR. r10: what the independent re-check drove")
  const noAddress = { mailing_address: null, mailing_city: null, mailing_state: null, mailing_zip: null }
  const send = (over: Row = {}) => quiet(() => dispatch.dispatchDirectMail({ brokerageId: "b1", contactId: "c1", recipientName: "Sim Person", mailingAddress: "1 River St", city: "Paducah", state: "KY", zip: "42001", templateId: "tmpl_x", pieceType: "letter", ...over })) as Promise<Row>
  await check("re-pull finds the same address: Lob's 'no' stands and the item says a lookup ran", async () => {
    seed(BAD); await drain(); await repullDone(null); week(); await drain()
    const c = tables.contacts[0]
    const why = (tables.self_heal_events ?? []).find((e) => e.outcome === "escalated")?.detail.reason ?? ""
    return (c.mailing_address_verified === false && c.mailing_address_source === "lob_cass" && /a fresh lookup found no other address/.test(why)) || [c, why]
  })
  await check("a Lob-verified recipient with the mail key missing: ten weekly runs, one escalation", async () => {
    seed(DELIVERABLE, { mailing_address_source: "lob_cass" }); delete process.env.LOB_API_KEY
    try { for (let i = 0; i < 10; i++) { await drain(); week() } } finally { process.env.LOB_API_KEY = "sim_key_not_real" }
    return items() === 1 || items()
  })
  await check("correcting the address releases a rested row", async () => {
    seed(null); for (let i = 0; i < 6; i++) { await drain(); week() }
    Object.assign(tables.contacts[0], { mailing_address: "12 Fixed Ave", mailing_address_verified: false, mailing_address_source: null })
    G.__SIM.verdict = DELIVERABLE; await drain()
    return G.__SIM.pieces === 1 || tally()
  })
  await check("single send, re-pull finds nothing, ten recovery passes: ONE item, with Lob's reason", async () => {
    seed(BAD); booked(); await single(); for (const q of tables.lead_enrichment_queue) q.status = "completed"
    for (let i = 1; i <= 10; i++) await pass(i * 600)
    const why = (tables.self_heal_events ?? []).filter((e) => e.outcome === "escalated").map((e) => e.detail.reason)
    return (why.length === 1 && /Lob says undeliverable/.test(why[0]) && !/provider key/.test(why[0])) || why
  })
  await check("an address held on the linked lead: one re-pull for the lead, campaign held, then the new address mails", async () => {
    seed(BAD, noAddress)
    tables.leads = [{ id: "l1", brokerage_id: "b1", contact_id: "c1", first_name: "Sim", last_name: "Person", mailing_address: "1 River St", mailing_city: "Paducah", mailing_state: "KY", mailing_zip: "42001", mailing_address_verified: true, mailing_address_source: "enrichment", updated_at: new Date().toISOString() }]
    await drain(); await drain()
    const first = [lookups(), tables.lead_enrichment_queue?.[0]?.lead_id, cmp().status, items()].join()
    Object.assign(tables.leads[0], { mailing_address: "9 New St", mailing_address_verified: false, mailing_address_source: "enrichment" })
    for (const q of tables.lead_enrichment_queue ?? []) q.status = "completed"
    G.__SIM.verdict = DELIVERABLE; await drain()
    return (first === "1,l1,planning,0" && cmp().status === "mailed" && G.__SIM.to?.address_line1 === "9 New St") || [first, cmp().status, tally()]
  })
  await check("address line 2 is sent to Lob and survives the standardized answer", async () => {
    seed({ ...DELIVERABLE, standardized: { primary_line: "100 MAIN ST" } })
    await send({ mailingAddress: "100 Main St", mailingAddress2: "Apt 4B" })
    const printed = `${G.__SIM.to?.address_line1} ${G.__SIM.to?.address_line2 ?? ""}`
    return (/4B/i.test(printed) && G.__SIM.asked?.[0]?.secondary_line === "Apt 4B") || [printed, G.__SIM.asked]
  })
  await check("unnecessary unit mails, no re-pull", async () => { seed({ verified: false, deliverability: "deliverable_unnecessary_unit", standardized: {} }); await drain(); return tally() === "1 checks, 0 lookups, 1 pieces, 0 items" || tally() })
  await check("an unknown bucket: nothing mailed, nothing stamped, nothing bought (contact and unlinked lead)", async () => {
    const odd = { verified: false, deliverability: "something_new", standardized: {} }
    seed(odd); await drain()
    const a = tally() === "1 checks, 0 lookups, 0 pieces, 0 items" && tables.contacts[0].mailing_address_source === "enrichment"
    seed(odd); Object.assign(cmp(), { contact_id: null, lead_id: "l1" })
    tables.leads = [{ id: "l1", brokerage_id: "b1", first_name: "Sim", last_name: "Person", mailing_address: "7 Oak Street", mailing_city: "Paducah", mailing_state: "KY", mailing_zip: "42001", mailing_address_verified: true, mailing_address_source: "enrichment" }]
    await drain()
    return (a && tally() === "1 checks, 0 lookups, 0 pieces, 0 items") || [a, tally()]
  })
  const returned = async () => {
    const { applyReturnedMailHandling } = await load("lib/direct-mail/piece-type.ts")
    return () => applyReturnedMailHandling(G.__MAIL, { brokerageId: "b1", recipient: { id: "r1", campaign_id: "m1", contact_id: "c1", address_line1: "1 River St", zip: "42001" } })
  }
  await check("a late return from an old address changes nothing", async () => {
    seed(null, { mailing_address: "9 New St", mailing_address_source: "lob_cass" }); await quiet(await returned())
    return (tables.contacts[0].mailing_address_verified === true && lookups() === 0) || [tables.contacts[0], lookups()]
  })
  await check("two copies of the returned-mail webhook at once: one re-pull", async () => {
    seed(null); const run = await returned(); await quiet(() => Promise.all([run(), run()]))
    return lookups() === 1 || lookups()
  })
  const comeBack = async (ids: string[], street: string, over: Row = {}) => {
    const { applyReturnedMailHandling } = await load("lib/direct-mail/piece-type.ts")
    seed(null, over)
    await quiet(() => Promise.all(ids.map((id) => applyReturnedMailHandling(G.__MAIL, { brokerageId: "b1", recipient: { id, campaign_id: "m1", contact_id: "c1", address_line1: street, zip: "42001" } }))))
  }
  await check("two different returned pieces for one person at once: one re-pull", async () => {
    await comeBack(["r1", "r2"], "1 River St")
    return lookups() === 1 || lookups()
  })
  await check("the return spells the held address differently (1 RIVER STREET): still the held address", async () => {
    await comeBack(["r1"], "1 RIVER STREET")
    return (tables.contacts[0].mailing_address_verified === false && lookups() === 1) || [tables.contacts[0].mailing_address_verified, lookups()]
  })
  await check("CONTROL a return from another unit leaves the corrected one alone", async () => {
    await comeBack(["r1"], "1 River St Apt 2", { mailing_address: "1 River St Apt 3" })
    return (tables.contacts[0].mailing_address_verified === true && lookups() === 0) || [tables.contacts[0].mailing_address_verified, lookups()]
  })
  await check("another tenant's record: no re-pull, no item", async () => {
    seed(null, { brokerage_id: "b2", mailing_address_verified: false, mailing_address_source: "lob_cass" })
    await quiet(() => dispatch.repairUndeliverableAddress({ brokerageId: "b1", contactId: "c1", addressLine: "1 River St" }))
    return (lookups() === 0 && items() === 0) || tally()
  })

  console.log("\nP. every billed request is metered")
  await check("a transient failure meters its request", async () => { G.__METER.length = 0; seed(null); await drain(); return (G.__SIM.checks === 1 && G.__METER.join() === "0.01") || [counts(), G.__METER] })
  await check("CONTROL a verdict meters once too, and no request meters nothing", async () => {
    G.__METER.length = 0; seed(DELIVERABLE); await drain(); await next()
    return G.__METER.join() === "0.01" || G.__METER
  })

  console.log("\nM. the agent's message after the automatic re-send (the real approval path)")
  const { approveClientMessage: approve } = await load("lib/agents/agent-client-messages.ts")
  const message = () => tables.agent_client_messages[0]
  const held = async () => {
    seed(null)
    tables.direct_mail_presets = [{ id: "p1", brokerage_id: "b1", is_active: true, piece_type: "letter", name: "Sim note", locked_letter_body: "Hello." }]
    tables.agent_client_messages = [{ id: "msg1", brokerage_id: "b1", status: "proposed", channel: "direct_mail", audience: "buyer", subject: "A note preset:p1", body: "Hello.", rationale: "A thank-you is due.", entity_type: "contact", entity_id: "c1", recipient_contact_id: "c1", recipient_lead_id: null }]
    await quiet(() => approve("msg1", "u1", undefined, G.__MAIL))
    return message().status === "failed" && /^Waiting on address check/.test(message().send_error)
  }
  await check("re-sent: the SAME row reads sent, 'Sent after address check' with the time", async () => {
    const was = await held()
    G.__SIM.verdict = DELIVERABLE
    await pass(31)
    const m = message()
    return (was && tables.agent_client_messages.length === 1 && m.status === "sent" && m.send_error === null && !!m.sent_at && /^A thank-you is due\. Sent after address check — \d{4}-\d\d-\d\d \d\d:\d\d UTC\.$/.test(m.rationale) && G.__SIM.pieces === 1) || { was, m, sim: counts() }
  })
  await check("escalated: the row says nothing was mailed and names the next step", async () => {
    const was = await held()
    for (let i = 1; i <= 8; i++) await pass(i * 600)
    const m = message()
    return (was && tables.agent_client_messages.length === 1 && m.status === "failed" && /nothing was mailed\. Next step: check the mailing address/.test(m.send_error) && G.__SIM.pieces === 0) || { was, m, sim: counts() }
  })

  console.log("\nI. one check per (contact, address)")
  const both = async (m: any) => {
    seed(DELIVERABLE)
    const send = (templateId: string) => m.dispatchDirectMail({ brokerageId: "b1", contactId: "c1", recipientName: "Sim Person", mailingAddress: "1 River St", city: "Paducah", state: "KY", zip: "42001", templateId, pieceType: "letter" }) as Promise<Row>
    const [a, b] = await quiet(() => Promise.all([send("tmpl_a"), send("tmpl_b")]))
    return (G.__SIM.checks === 1 && G.__SIM.pieces === 1 && [a, b].filter((r) => r.success).length === 1 && [a, b].some((r) => r.deferred === true)) || { a, b, sim: counts() }
  }
  await check("two sends at once buy 1 check; the other is deferred", () => both(dispatch))
  const control = async (name: string, fixed: string, defect: string) => check(`CONTROL ${name}`, async () => {
    const src = readFileSync(join(ROOT, "lib/providers/dispatch.ts"), "utf8")
    const bad = src.replace(fixed, () => defect)
    if (bad === src) throw new Error("mutation anchor not found")
    const path = join(ROOT, `lib/providers/__tzc_mail_mutant${defect.length}.ts`)
    writeFileSync(path, bad)
    try { return (await both(await import(pathToFileURL(path).href))) !== true } finally { unlinkSync(path) }
  })
  await control("with no claim the two buy twice", "idempotencyKey: claimKey,", "cycle: null,")
  await control("with the contact gate removed nothing is checked", "  if (addressHeld) return addressHeld\n", "")

  console.log(`\nWAVE160 TZC MAIL: ${passed} passed, ${failed} failed`)
  console.log("BLIND SPOTS: only an agent client message is updated after an automatic re-send (other single sends keep no row of their own); the card is server-rendered, not opened in a browser.")
  process.exit(failed ? 1 : 0)
}
main().catch((e) => { console.error(e); process.exit(1) })
