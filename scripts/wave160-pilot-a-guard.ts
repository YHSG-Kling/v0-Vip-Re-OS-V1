/**
 * scripts/wave160-pilot-a-guard.ts — WAVE 160, PILOT A: the signed deal's deadlines and backups.
 *
 * REBUILT 2026-12-30 after the container change. It holds the sections that could be restored: the deal deadline loops
 * (with the AI-off case), backup offers, and the signed-deal screen. The earlier sections that drove FormWizard → DocuSign →
 * signed packet were lost with the old machine and are NOT in this file.
 *
 * Run:  npx tsx --conditions=react-server scripts/wave160-pilot-a-guard.ts
 * Evidence label: SIMULATED — the database is in memory; nothing is sent.
 */
import { registerHooks } from "node:module"
import { existsSync, readFileSync, statSync, writeFileSync } from "node:fs"
import { pathToFileURL } from "node:url"
import { createHash, createHmac } from "node:crypto"
import { join } from "node:path"
import { stripComments } from "./strip-comments"
import { memSupabase, type Row } from "./in-memory-supabase"

const ROOT = process.cwd()
let passed = 0, failed = 0
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; console.log(`  ✓ ${name}`) }
  else { failed++; console.log(`  ✗ ${name}${detail === undefined ? "" : ` — ${JSON.stringify(detail)?.slice(0, 600)}`}`) }
}
const code = (f: string) => (existsSync(join(ROOT, f)) ? stripComments(readFileSync(join(ROOT, f), "utf8")) : "")
const G = globalThis as any
const F = (G.__PA = { db: null as any, seat: null as string | null, ev: [] as string[] })

const dataUrl = (c: string) => `data:text/javascript,${encodeURIComponent(c)}`
const REPLACE: Record<string, string> = {
  "lib/supabase/service.ts": "export function createServiceClient(){ return globalThis.__PA.db }",
  "lib/supabase/server.ts": "export async function createClient(){ return globalThis.__PA.db }; export const createServerClient = createClient",
  "lib/kernel/action-ledger.ts": "export async function withActionLedger(_c, run){ return run() }; export async function ledgerToolCall(_c, run){ return run() }; export async function ledgerSessionAction(_c, run){ globalThis.__PA.ev.push('ledger:'+_c.action); return run() }; export const governanceRecord = () => ({})",
  // The provider choice is where a packet leaves the building: counted, and refused here (no provider is reached).
  "lib/integrations/resolve-esign-provider.ts": "export async function resolveESignChoice(){ globalThis.__PA.esignAsked = (globalThis.__PA.esignAsked||0)+1; return globalThis.__PA.esignChoice ?? { ok: false, error: 'no provider in this guard' } }; export async function resolveESignProviderForActor(){ return globalThis.__PA.provider }",
  // The one egress door (the DocuSign account is mocked) and the filing service (rows only: no classifier, no model).
  "lib/agentic-os/connector-gateway.ts": "export async function callConnector(r){ return globalThis.__PA.connector(r) }",
  "lib/documents/upload-document.ts": "export async function uploadDocument(d){ const t = globalThis.__PA.db.tables.documents ||= []; if (t.some(x => x.id === d.documentId)) return { success: false, error: 'duplicate key' }; t.push({ id: d.documentId, brokerage_id: d.brokerageId, storage_url: d.storageUrl, document_type: d.documentType ?? null, metadata: { linked_offer_id: d.offerId ?? null, ...(d.metadata || {}) }, offer_id: d.offerId ?? null }); return { success: true, documentId: d.documentId } }",
  "lib/kernel/manager-signals.ts": "export async function publishManagerSignal(){ globalThis.__PA.ev.push('publishManagerSignal'); return { ok: true } }",
}
const GATE = "lib/kernel/compliance/representation-gate.ts"
const gateReal = pathToFileURL(join(ROOT, GATE)).href + "?real"
if (existsSync(join(ROOT, GATE))) REPLACE[GATE] = `export * from "${gateReal}"; import * as R from "${gateReal}"; export async function loadAndDecideOfferRepresentation(...a){ const r = await R.loadAndDecideOfferRepresentation(...a); if (globalThis.__PA.reviewerApproved && r.decision) r.decision = { ...r.decision, verdict: "allow", blockingReasons: [] }; return r }`
const BY_SPEC: Record<string, string> = {
  "server-only": "export {}",
  "next/cache": "export function revalidatePath(){}; export function revalidateTag(){}; export function unstable_noStore(){}; export function unstable_cache(f){ return f }",
  "next/headers": "export async function headers(){ return new Map() }; export async function cookies(){ return { get(){}, getAll(){ return [] }, set(){}, delete(){} } }",
}
process.env.NEXT_PUBLIC_SUPABASE_URL ||= "http://in-memory.invalid"
process.env.SUPABASE_SERVICE_ROLE_KEY ||= "in-memory-not-a-key"
const real = (p: string) => pathToFileURL(join(ROOT, p)).href
registerHooks({
  resolve(spec: string, ctx: any, next: any) {
    if (BY_SPEC[spec] !== undefined) return { url: dataUrl(BY_SPEC[spec]), shortCircuit: true }
    const rel = spec.startsWith("@/") ? spec.slice(2) : null
    const hit = rel ? [rel, `${rel}.ts`, `${rel}.tsx`, `${rel}/index.ts`].map((c) => join(ROOT, c)).find((p) => existsSync(p) && !statSync(p).isDirectory()) : null
    const r = hit ? { url: pathToFileURL(hit).href, shortCircuit: true } : next(spec, ctx)
    const rep = String(r.url ?? "").endsWith("?real") ? undefined : Object.keys(REPLACE).find((k) => String(r.url ?? "").split("?")[0] === real(k))
    return rep ? { url: dataUrl(REPLACE[rep]), shortCircuit: true } : r
  },
})
const load = async (f: string): Promise<any> => { try { return await import(real(f)) } catch (e) { check(`module loads: ${f}`, false, String((e as Error).message).slice(0, 300)); return {} } }
const quiet = async <T>(f: () => Promise<T>): Promise<T> => { const k = { log: console.log, warn: console.warn, error: console.error }; console.log = console.warn = console.error = () => {}; try { return await f() } finally { Object.assign(console, k) } }
async function sec(name: string, fn: () => Promise<void>) {
  console.log(`\n${name}`)
  try { await fn() } catch (e) { check(`${name} ran`, false, String((e as Error).stack ?? e).slice(0, 500)) }
}

/** A DocuSign-shaped provider that answers: envelopes and sends are counted, nothing leaves the process. */
function workingProvider() {
  F.envelopes = 0; F.sends = 0
  const provider = {
    createTransaction: async () => ({ success: true, externalTransactionId: `ENV-SPOUSE-${++F.envelopes}` }),
    attachForms: async ({ forms }: { forms: unknown[] }) => ({ success: true, attachedCount: forms.length }),
    sendForSignature: async () => { F.sends++; return { success: true } },
  }
  F.esignChoice = { ok: true, kind: "api", providerName: "docusign", resolved: { provider, providerName: "docusign", resolvedScope: "brokerage", isDefault: false } }
}
const u = (n: number) => `0b000000-0000-4000-8000-${String(n).padStart(12, "0")}`
const B = u(1), L = u(2), AG = u(3), AU = u(4), AG2 = u(15), OTHER = u(16), BUYER = u(20), SELLER = u(21), O = u(40)
const ADDRESS = { street: "14 Cedar Run" }
async function world() {
  F.ev = []
  F.db = memSupabase({
    brokerages: [{ id: B }],
    users: [{ id: AU, brokerage_id: B, team_id: null, user_type: "agent" }, { id: OTHER, brokerage_id: B, team_id: null, user_type: "agent" }],
    agents: [{ id: AG, user_id: AU, brokerage_id: B }, { id: AG2, user_id: OTHER, brokerage_id: B }],
    contacts: [{ id: BUYER, brokerage_id: B }, { id: SELLER, brokerage_id: B }],
    listings: [{ id: L, brokerage_id: B, agent_id: AG2, seller_contact_id: SELLER, address: ADDRESS.street, status: "active", deleted_at: null, metadata: {} }],
    offers: [{ id: O, brokerage_id: B, agent_id: AG, contact_id: BUYER, listing_id: null, parent_offer_id: null, property_address: ADDRESS.street, offer_price: 400000, status: "submitted", response_deadline: null, metadata: {}, transaction_id: null }],
    transactions: [], activities: [], teams: [], notifications: [], platform_settings: [], events: [], lifecycle_events: [],
  })
}

/** An in-memory private bucket beside the in-memory tables, and the session the server actions read. */
function withStorage(files: Map<string, Uint8Array>) {
  F.db.storage = { from: (b: string) => ({
    download: async (p: string) => files.has(`${b}/${p}`) ? { data: new Blob([files.get(`${b}/${p}`)! as BlobPart]), error: null } : { data: null, error: { message: "not found" } },
    upload: async (p: string, body: any) => { files.set(`${b}/${p}`, new Uint8Array(body)); return { data: { path: p }, error: null } },
    createSignedUrl: async (p: string) => ({ data: { signedUrl: `https://signed.invalid/${b}/${p}` }, error: null }),
  }) }
  F.db.auth = { getUser: async () => ({ data: { user: F.seat ? { id: F.seat } : null } }) }
}

async function packetWorld() {
  await world()
  const files = new Map<string, Uint8Array>()
  withStorage(files)
  F.db.tables.users.forEach((x: Row) => Object.assign(x, { status: "active", deleted_at: null, platform_role: null, location_id: null }))
  F.db.tables.agents.forEach((x: Row) => Object.assign(x, { is_active: true }))
  Object.assign(F.db.tables.listings[0], { address: "14 Cedar Run", city: "Port Wren", state: "FL", zip: "34201", list_price: 415000, legal_description: "Lot 7, Block 2, Cedar Run Sample Subdivision" })
  // FIXTURE MOVED (wave 160): the agent has recorded the seller as not married, which the joinder rule asks for in FL; 7c and 8 set their own
  F.db.tables.listings[0].metadata = { ...(F.db.tables.listings[0].metadata ?? {}), spouse_joinder: { fact: "unmarried", stated_by: "seller", attested_by: AU, at: "2027-03-01T00:00:00Z" } }
  F.seat = AU
  return files
}

type Source = Record<string, [value: string, source: string]>

/** Run the FormWizard's own fill action on a sample form and read every field back out of the saved PDF. */
async function fillAndReadBack(files: Map<string, Uint8Array>, name: string, blank: Uint8Array, input: Record<string, unknown>) {
  const { prefillStorageFormAction } = await load("app/actions/buyer-offer/prefill-storage-form.ts")
  const { readPdfTextFields } = await load("lib/forms/pdf-form-fill.ts")
  const formPath = `brokerage/${B}/${name}.pdf`
  files.set(`brokerage-forms/${formPath}`, blank)
  const r = await quiet<any>(() => prefillStorageFormAction({ formPath, ...input }))
  const bytes = r.filledPath ? files.get(`brokerage-forms/${r.filledPath}`)! : null
  const fields: Array<{ name: string; value: string }> = bytes ? await readPdfTextFields(bytes) : []
  if (bytes && process.env.PA_OUT) writeFileSync(join(process.env.PA_OUT, `${name}.pdf`), bytes)
  return { r, bytes, fields, filledPath: r.filledPath as string | undefined }
}
const wrongFields = (fields: Array<{ name: string; value: string }>, source: Source) =>
  [...new Set([...fields.map((f) => f.name), ...Object.keys(source)])].filter((n) => (fields.find((f) => f.name === n)?.value ?? "<absent>") !== (source[n]?.[0] ?? ""))

async function section1() {
  const S = await load("scripts/wave160-pilot-a-packet.ts")
  const W = await load("lib/forms/form-wizard-sequence.ts")
  const { dispatchEsignPacket } = await load("lib/esign/dispatch-packet.ts")
  const files = await packetWorld()
  const outside = "88 Saltmeadow Lane"
  const listingIntake = { representation: "exclusive_right_to_sell", listing_start: "2027-03-01", listing_end: "2027-09-01", list_price_confirmed: true, special_terms: "Washer and dryer stay.", pre_1978: false, hoa: false }
  const offerIntake = { property_source: "outside", offer_price: 512000, financing_type: "conventional", earnest_money: 10000, closing_date: "2027-04-15", inspection_period_days: 10, financing_contingency_days: 30, appraisal_contingency: false, sale_of_buyer_home: false, pre_1978: false, hoa: false }
  check("the intake has no unanswered required question for either purpose", W.missingRequiredIntake("listing", listingIntake).length === 0 && W.missingRequiredIntake("offer", offerIntake).length === 0, [W.missingRequiredIntake("listing", listingIntake), W.missingRequiredIntake("offer", offerIntake)])
  check("[control] an unanswered required question is named", W.missingRequiredIntake("offer", { ...offerIntake, offer_price: "" }).some((p: string) => /offer price/i.test(p)))
  const terms = W.offerTermsToCreateOfferFields(offerIntake)

  const listing = await fillAndReadBack(files, "listing-agreement", await S.sampleForm("Exclusive Listing Agreement (sample)", S.LISTING_FIELDS), {
    listingId: L, parties: { mode: "listing", buyers: [], sellers: ["Rosalind Ferry"], agentName: "Jordan Reyes" },
    fieldValues: { "List Price": "415000", "Listing Start Date": listingIntake.listing_start, "Listing Expiration Date": listingIntake.listing_end, "Representation": "Exclusive right to sell", "Special Terms": listingIntake.special_terms },
  })
  const offer = await fillAndReadBack(files, "buyer-offer-outside-listing", await S.sampleForm("Residential Purchase Offer (sample)", S.OFFER_FIELDS), {
    propertyAddress: outside, propertyCity: "Bayhollow", propertyState: "FL", parties: { mode: "offer", buyers: ["Aisha Morgan"], sellers: ["Devon Kirk"], agentName: "Jordan Reyes" },
    fieldValues: { "Property Zip": "34215", "Offer Price": String(terms.offer_price), "Earnest Money": String(terms.earnest_money), "Financing Type": terms.financing_type, "Closing Date": terms.closing_date, "Inspection Period Days": String(terms.inspection_period_days), "Financing Contingency Days": String(terms.financing_contingency_days) },
  })
  const counter = await fillAndReadBack(files, "counteroffer", await S.sampleForm("Counteroffer No. 1 (sample)", S.COUNTER_FIELDS), {
    propertyAddress: outside, parties: { mode: "offer", buyers: ["Aisha Morgan"], sellers: ["Devon Kirk"], agentName: null },
    fieldValues: { "Original Offer Price": String(terms.offer_price), "Counter Price": "527500", "Counter Closing Date": "2027-04-22", "Counter Response Deadline": "2027-03-05 17:00", "Counter Terms": "Seller to retain the porch swing." },
  })
  const listingSource: Source = { "Seller Name": ["Rosalind Ferry", "party"], "Property Address": ["14 Cedar Run", "listing"], "Property City": ["Port Wren", "listing"], "Property State": ["FL", "listing"], "Property Zip": ["34201", "listing"], "Legal Description": ["Lot 7, Block 2, Cedar Run Sample Subdivision", "listing"], "List Price": ["415000", "typed"], "Listing Start Date": ["2027-03-01", "intake"], "Listing Expiration Date": ["2027-09-01", "intake"], "Representation": ["Exclusive right to sell", "intake"], "Listing Agent Name": ["Jordan Reyes", "party"], "Special Terms": ["Washer and dryer stay.", "intake"] }
  const offerSource: Source = { "Buyer Name": ["Aisha Morgan", "party"], "Seller Name": ["Devon Kirk", "party"], "Property Address": [outside, "entered"], "Property City": ["Bayhollow", "entered"], "Property State": ["FL", "entered"], "Property Zip": ["34215", "typed"], "Offer Price": ["512000", "intake"], "Earnest Money": ["10000", "intake"], "Financing Type": ["conventional", "intake"], "Closing Date": ["2027-04-15", "intake"], "Inspection Period Days": ["10", "intake"], "Financing Contingency Days": ["30", "intake"], "Buyer Agent Name": ["Jordan Reyes", "party"] }
  const counterSource: Source = { "Buyer Name": ["Aisha Morgan", "party"], "Seller Name": ["Devon Kirk", "party"], "Property Address": [outside, "entered"], "Original Offer Price": ["512000", "offer"], "Counter Price": ["527500", "typed"], "Counter Closing Date": ["2027-04-22", "typed"], "Counter Response Deadline": ["2027-03-05 17:00", "typed"], "Counter Terms": ["Seller to retain the porch swing.", "typed"], "Listing Agent Name": ["", "not ours"] }
  for (const [label, doc, source] of [["listing agreement", listing, listingSource], ["buyer offer on an outside listing", offer, offerSource], ["counteroffer", counter, counterSource]] as const) {
    check(`${label}: a real PDF is saved and every field equals its source (${doc.fields.length} read back)`, doc.r.success === true && doc.fields.length > 0 && wrongFields(doc.fields, source).length === 0, { error: doc.r.error, wrong: wrongFields(doc.fields, source), got: doc.fields })
    check(`${label}: nothing required is left empty`, Array.isArray(doc.r.requiredEmpty) && doc.r.requiredEmpty.length === 0, doc.r.requiredEmpty)
  }
  check("[control] the read-back catches one wrong value", wrongFields(offer.fields, { ...offerSource, "Offer Price": ["1", "planted"] }).join() === "Offer Price")

  const gap = await fillAndReadBack(files, "offer-missing-closing", await S.sampleForm("Residential Purchase Offer (sample)", S.OFFER_FIELDS), {
    propertyAddress: outside, propertyCity: "Bayhollow", propertyState: "FL", parties: { mode: "offer", buyers: ["Aisha Morgan"], sellers: ["Devon Kirk"], agentName: "Jordan Reyes" },
    fieldValues: { "Property Zip": "34215", "Offer Price": "512000", "Earnest Money": "10000", "Financing Type": "conventional", "Inspection Period Days": "10", "Financing Contingency Days": "30" },
  })
  check("a required field left empty is flagged by name before signing", JSON.stringify(gap.r.requiredEmpty) === '["Closing Date"]', gap.r.requiredEmpty)
  const send = (path: string) => quiet<any>(() => dispatchEsignPacket(F.db, { brokerageId: B, userId: AU, teamId: null, transactionType: "purchase", propertyAddress: outside, signers: [{ name: "Aisha Morgan", email: "aisha@example.com", role: "buyer" }], documents: [{ name: "Offer", storagePath: path }] }))
  F.esignAsked = 0
  const refused = await send(gap.filledPath!)
  check("it is never sent: the send refuses naming the field, before a provider is chosen", refused.ok === false && /"Closing Date"/.test(refused.error ?? "") && F.esignAsked === 0, { refused, asked: F.esignAsked })
  await send(offer.filledPath!)
  check("[control] the complete offer goes on to the e-sign provider", F.esignAsked === 1, F.esignAsked)
  return { files }
}

/** The DocuSign account, mocked at the one egress door: every request is kept, and the answers follow the v2.1 responses. */
const ENVELOPE = "7d3c1c2e-1111-4222-8333-944444444444"
function docusignMock(signed: { bytes: Uint8Array }) {
  const sent: Array<{ method: string; path: string; body?: any; query?: any }> = []
  F.connector = async (req: any) => {
    const ok = (data: unknown) => ({ ok: true, status: 200, data, error: null })
    if (req.connector === "asset-download") return ok(Buffer.from(signed.bytes))
    const path = String(req.path).replace(/^restapi\/v2\.1\/accounts\/[^/]+/, "")
    const method = req.method ?? "GET"
    sent.push({ method, path, body: req.body, query: req.query })
    if (method === "POST" && path === "/envelopes") return ok({ envelopeId: ENVELOPE })
    if (path.endsWith("/views/sender")) return ok({ url: "https://demo.docusign.net/Signing/sender.invalid" })
    if (method === "GET" && path === `/envelopes/${ENVELOPE}`) return ok({ status: "completed", completedDateTime: "2027-03-03T10:00:00Z" })
    if (method === "GET" && path === `/envelopes/${ENVELOPE}/documents`) return ok({ envelopeDocuments: [{ documentId: "1", name: "Offer.pdf", type: "content" }] })
    if (method === "GET") return ok(Buffer.from(signed.bytes))
    return ok({})
  }
  return sent
}

/** Every key of a request body, checked against the property names of its eSignature v2.1 definition. */
function unknownKeys(shape: Record<string, string[]>, def: string, body: any, at = def): string[] {
  const CHILD: Record<string, string> = { "envelopeDefinition.documents": "document", "envelopeRecipients.signers": "signer", "signer.tabs": "tabs", "tabs.signHereTabs": "signHere", "tabs.initialHereTabs": "initialHere", "tabs.dateSignedTabs": "dateSigned", "envelopeViewRequest.settings": "envelopeViewSettings" }
  const props = def === "envelopeRecipients" ? ["signers"] : shape[def]
  return Object.entries(body ?? {}).flatMap(([k, v]) => {
    if (!props?.includes(k)) return [`${at}.${k}`]
    const child = CHILD[`${def}.${k}`]
    return child ? (Array.isArray(v) ? v : [v]).flatMap((x) => unknownKeys(shape, child, x, `${at}.${k}`)) : []
  })
}

async function section2() {
  const shape = JSON.parse(readFileSync(join(ROOT, "scripts/fixtures/docusign-esign-v2.1-shape.json"), "utf8")).definitions
  const files = await packetWorld()
  const { DocusignProvider } = await load("lib/integrations/providers/docusign-provider.ts")
  const { anchorsForProvider } = await load("lib/forms/esign-anchor-adapters.ts")
  const { sampleForm, OFFER_FIELDS } = await load("scripts/wave160-pilot-a-packet.ts")
  const signed = { bytes: await sampleForm("Signed copy (mock)", OFFER_FIELDS) }
  const sent = docusignMock(signed)
  const provider = new DocusignProvider({ apiKey: "mock-token", profileId: "mock-account", baseUri: "https://demo.docusign.net" })
  const address = `88 Saltmeadow Lane, ${"Unit 1200 Building C ".repeat(5)}`
  const made = await provider.createTransaction({ propertyAddress: address, transactionType: "purchase" })
  await provider.attachForms({ externalTransactionId: ENVELOPE, forms: [{ formName: "Offer", formUrl: "https://signed.invalid/offer.pdf" }] })
  const tags = anchorsForProvider("docusign", [{ key: "b1", role: "buyer", type: "signature", fieldName: "BuyerSignature" }, { key: "b2", role: "buyer", type: "initial", fieldName: "BuyerInitial" }, { key: "s1", role: "seller", type: "date", fieldName: "SellerDate" }])
  const request = { externalTransactionId: ENVELOPE, documentId: O, signers: [{ name: "Aisha Morgan", email: "aisha@example.com", role: "buyer" }, { name: "Devon Kirk", email: "devon@example.com", role: "seller" }], tags, message: `Please sign the offer for ${address}` }
  await provider.sendForSignature(request)
  await provider.prepareEmbeddedSend(request, "https://app.invalid/return")
  const DEF: Array<[RegExp, string]> = [[/^POST \/envelopes$/, "envelopeDefinition"], [/^PUT .*\/documents$/, "envelopeDefinition"], [/^POST .*\/recipients$/, "envelopeRecipients"], [/^POST .*\/views\/sender$/, "envelopeViewRequest"], [/^PUT \/envelopes\/[^/]+$/, "envelope"]]
  const bodies = sent.filter((s) => s.body).map((s) => ({ ...s, def: DEF.find(([re]) => re.test(`${s.method} ${s.path}`))?.[1] ?? "" }))
  const unknown = bodies.flatMap((s) => (s.def ? unknownKeys(shape, s.def, s.body) : [`no definition for ${s.method} ${s.path}`]))
  check("the envelope is created as a draft, documents attached, signers and tabs added, then sent (REST v2.1 paths)", made.success && ["POST /envelopes", `PUT /envelopes/${ENVELOPE}/documents`, `POST /envelopes/${ENVELOPE}/recipients`, `PUT /envelopes/${ENVELOPE}`, `POST /envelopes/${ENVELOPE}/views/sender`].every((p) => sent.some((s) => `${s.method} ${s.path}` === p)), sent.map((s) => `${s.method} ${s.path}`))
  check("every key of every request body is a property of its eSignature definition", bodies.length >= 5 && unknown.length === 0, unknown)
  check("[control] a key DocuSign does not define is caught", unknownKeys(shape, "signer", { email: "a", recipientRole: "Buyer" }).join() === "signer.recipientRole")
  check("no email subject is over the 100-character limit", bodies.filter((s) => s.body.emailSubject).length >= 2 && bodies.every((s) => !s.body.emailSubject || s.body.emailSubject.length <= 100), bodies.map((s) => s.body.emailSubject?.length))
  const doc = bodies.find((s) => s.path.endsWith("/documents"))!.body.documents[0]
  check("the document travels base64 with a name, extension and id, and decodes to the PDF", doc.documentId === "1" && doc.fileExtension === "pdf" && Buffer.from(doc.documentBase64, "base64").subarray(0, 5).toString() === "%PDF-")

  // ── the Connect callback, through the real route ────────────────────────
  process.env.DOCUSIGN_WEBHOOK_SECRET = "guard-only-hmac-secret"
  Object.assign(F.db.tables.offers[0], { provider_envelope_id: ENVELOPE, buyer_signed_at: null, esign_status: "sent" })
  F.db.tables.documents = []
  F.provider = { providerName: "docusign", provider }
  const route = await load("app/api/webhooks/docusign/route.ts")
  const { NextRequest } = await import("next/server")
  const body = JSON.stringify({ event: "envelope-completed", data: { envelopeId: ENVELOPE, envelopeSummary: { status: "completed" } } })
  const mac = createHmac("sha256", process.env.DOCUSIGN_WEBHOOK_SECRET).update(body).digest("base64")
  const call = (headers: Record<string, string>, raw = body) => quiet<any>(() => route.POST(new NextRequest("https://app.invalid/api/webhooks/docusign", { method: "POST", headers, body: raw })))
  const wrong = await call({ "x-docusign-signature-1": createHmac("sha256", "another-secret").update(body).digest("base64") })
  const altered = await call({ "x-docusign-signature-1": mac }, body.replace("completed", "declined"))
  const none = await call({})
  check("a wrong HMAC, an altered body and a missing header are each refused (401) and nothing is kept", wrong.status === 401 && altered.status === 401 && none.status === 401 && F.db.tables.documents.length === 0, [wrong.status, altered.status, none.status])
  const one = JSON.stringify({ event: "recipient-completed", data: { envelopeId: ENVELOPE, envelopeSummary: { status: "sent" } } })
  await call({ "x-docusign-signature-1": createHmac("sha256", process.env.DOCUSIGN_WEBHOOK_SECRET!).update(one).digest("base64") }, one)
  check("one signer of several finishing is not fully signed: nothing is stamped or kept", F.db.tables.offers[0].esign_status !== "fully_signed" && !F.db.tables.offers[0].fully_signed_contract_received_at && F.db.tables.documents.length === 0, F.db.tables.offers[0])
  const recipients = bodies.find((s) => s.path.endsWith("/recipients"))!.body.signers as Row[]
  check("the envelope's recipients are exactly the signers given: each name with its own email, none added or dropped", recipients.map((r) => `${r.name}<${r.email}>`).join() === request.signers.map((r) => `${r.name}<${r.email}>`).join(), recipients)
  const first = await call({ "x-docusign-signature-1": mac })
  const kept = () => F.db.tables.documents.filter((d: Row) => d.metadata?.upload_source === "provider_retained")
  const after = kept().length, bells = F.db.tables.notifications.length
  check("a correct HMAC is accepted and the signed copy and certificate are retrieved and kept", first.status === 200 && after === 2, { status: first.status, body: await first.clone().text(), after })
  const combined = kept().find((d: Row) => d.metadata.external_document_id === "combined")
  const sha = createHash("sha256").update(signed.bytes).digest("hex")
  check("the kept copy's SHA-256 is pinned to the bytes retrieved", combined?.metadata?.sha256 === sha, { pinned: combined?.metadata?.sha256, sha })
  const again = await call({ "x-docusign-signature-2": mac, "x-docusign-signature-1": "bm90LWl0" })
  check("a duplicate callback (the account's second HMAC key) changes nothing: same copies, no new bell", again.status === 200 && kept().length === after && F.db.tables.notifications.length === bells, { status: again.status, kept: kept().length, bells: [bells, F.db.tables.notifications.length] })
  files.set(`documents/${combined?.metadata?.storage_path}`, new TextEncoder().encode("%PDF-1.7 altered after signing"))
  const tampered = await call({ "x-docusign-signature-1": mac })
  check("a tampered kept copy is refused (500) and raised to a person", tampered.status === 500 && /no longer matches the SHA-256/.test(await tampered.clone().text()) && (F.db.tables.self_heal_events ?? []).some((e: Row) => e.outcome === "escalated"), { status: tampered.status, body: await tampered.clone().text() })
}

/** An outside-listing chain: offer (buyer) -> counter 1 (seller) -> counter 2 (buyer), with the paper of the final contract. */
const C1 = u(41), C2 = u(42), DOC = u(50), TC_OTHER = u(61)
const signedBy = (...who: Array<[role: string, signed: boolean, name?: string]>) => ({ signatures: who.map(([signer_role, signed, signer_name]) => ({ signer_role, signed, signer_name })), initials: ["buyer", "seller"].map((signer_role) => ({ signer_role, all_required_initials_present: true })) })
async function chainWorld(final: Row = {}) {
  await packetWorld()
  const at = "2027-03-02T12:00:00Z"
  const row = (id: string, parent: string | null, n: number, extra: Row) => ({ id, brokerage_id: B, agent_id: AG, contact_id: BUYER, listing_id: null, parent_offer_id: parent, property_address: ADDRESS.street, offer_type: n ? "counter" : "standard", current_round: n + 1, status: "countered", offer_price: 400000 + n * 1000, financing_type: "cash", buyer_signed_at: null, seller_signed_at: null, seller_response_type: null, fully_signed_contract_received_at: null, compliance_passed_at: null, transaction_id: null, esign_status: null, metadata: {}, created_at: at, earnest_money: 10000, closing_date: "2027-04-15", response_deadline: null, ...extra })
  F.db.tables.offers = [
    row(O, null, 0, { buyer_signed_at: at }),
    row(C1, O, 1, { seller_signed_at: at }),
    row(C2, C1, 2, { status: "accepted", buyer_signed_at: at, seller_signed_at: at, fully_signed_contract_received_at: at, compliance_passed_at: at, ...final }),
  ]
  F.db.tables.documents = [{ id: DOC, brokerage_id: B, classification: "signed_contract", metadata: { linked_offer_id: C2 }, offer_id: C2, contact_id: BUYER, listing_id: null, transaction_id: null, signature_completeness: signedBy(["buyer", true], ["seller", true]), extracted_fields: { price: 402000, earnest_money_amount: 10000, closing_date: "2027-04-15", property_address: ADDRESS.street }, ai_extraction_status: "completed", scanned_at: at, scan_error: null, classification_confidence: "high", deleted_at: null, created_at: at }]
  F.db.tables.contract_term_versions = []
  F.db.tables.brokerage_required_documents = []
  // the compliance checkpoint's own audit row, written by its real writer's event name
  F.db.tables.activities = final.compliance_passed_at === null ? [] : [C1, C2].map((id) => ({ id: `ev-${id}`, brokerage_id: B, entity_type: "offer", entity_id: id, activity_type: PASSED_EVENT, status: "completed", created_at: at }))
}
let PASSED_EVENT = ""
const gate = async (offerId: string, brokerageId = B) => {
  const G1 = await load("lib/transactions/transaction-creation-gate.ts")
  return quiet<any>(() => G1.assertTransactionCreationAllowed(F.db, { brokerageId, offerId, contactIds: [BUYER], agentUserId: AU, dealType: "buyer", stateCode: "FL" }))
}
const why = (r: any) => (r.refusals ?? []).map((x: any) => `${x.requirement}: ${x.message}`).join(" | ")

async function section3() {
  PASSED_EVENT = (await load("lib/buyer-offer/offer-lifecycle.ts")).OFFER_AUDIT_EVENT?.COMPLIANCE_PASSED ?? (await load("lib/buyer-offer/compliance-gate.ts")).OFFER_AUDIT_EVENT?.COMPLIANCE_PASSED
  const { createTransactionFromOffer } = await load("lib/transactions/offer-bridge.ts")
  const { submitOfferToCompliance } = await load("app/actions/buyer-offer/submit-to-compliance.ts")
  const made = () => F.db.tables.transactions.length
  const create = () => quiet<any>(() => createTransactionFromOffer({ offerId: C2, brokerageId: B, contractDate: "2027-03-02", compliancePassedAt: "2027-03-02T12:00:00Z", contractTerms: {} }).catch((e: Error) => ({ success: false, error: e.message })))

  await chainWorld({ buyer_signed_at: null })
  const half = await gate(C2)
  check("the final counter signed by one side only forms no contract", half.allowed === false && /fully_executed/.test(why(half)), why(half))
  await chainWorld({ fully_signed_contract_received_at: null })
  const undelivered = await gate(C2)
  check("signed by both but the executed copy not delivered forms no contract", undelivered.allowed === false && /fully_executed/.test(why(undelivered)), why(undelivered))
  await chainWorld()
  F.db.tables.documents[0].signature_completeness = signedBy(["buyer", true, "Aisha Morgan"], ["co_buyer", false, "Sam Morgan"], ["seller", true])
  const co = await gate(C2)
  check("a named co-buyer's blank signature block holds the contract, naming them", co.allowed === false && /Sam Morgan/.test(why(co)), why(co))

  await chainWorld()
  const ok = await gate(C2)
  check("[control] every party signed the final counter and it is delivered: the gate allows", ok.allowed === true, why(ok))
  const TG = await load("lib/offers/governing-terms.ts")
  const packet = await quiet<any>(() => TG.governingOfferPacket(F.db, B, C2))
  check("the contract is the buyer-signed original, each signed counter and the acceptance of the last, in order", JSON.stringify(packet.packet?.sequence ?? packet.sequence) === JSON.stringify([O, C1, C2]), packet)
  // the superseded counter: both signatures on counter 1, which was then countered again and never accepted
  await chainWorld({ status: "submitted", seller_signed_at: null, fully_signed_contract_received_at: null, compliance_passed_at: null })
  // counter 2 was written on the 2nd; the buyer signed the superseded counter 1 the day after
  Object.assign(F.db.tables.offers[1], { buyer_signed_at: "2027-03-03T12:00:00Z", fully_signed_contract_received_at: "2027-03-03T12:00:00Z", compliance_passed_at: "2027-03-02T12:00:00Z" })
  F.db.tables.activities = [{ id: "ev-c1", brokerage_id: B, entity_type: "offer", entity_id: C1, activity_type: PASSED_EVENT, status: "completed", created_at: "2027-03-02T12:00:00Z" }]
  F.db.tables.documents[0].offer_id = C1
  F.db.tables.documents[0].extracted_fields.price = 401000 // the superseded paper agrees with its own row: only its place in the chain is wrong
  F.db.tables.documents[0].metadata = { linked_offer_id: C1 }
  const stale = await gate(C1)
  check("a signed but superseded counter never forms a contract", stale.allowed === false && /governing_packet/.test(why(stale)), why(stale))

  await chainWorld()
  const [first, second] = [await create(), await create()]
  check("the transaction is created once: a duplicate completion callback is refused", first.success === true && second.success === false && made() === 1, { first, second, n: made() })
  check("its price and closing date are the final counter's, not the original's", F.db.tables.transactions[0]?.purchase_price === 402000 && F.db.tables.transactions[0]?.close_date === "2027-04-15", F.db.tables.transactions[0])
  const again = await gate(C2)
  check("the gate refuses the same contract a second time", again.allowed === false && /already became transaction/.test(why(again)), why(again))

  const other = await (async () => { await chainWorld(); F.db.tables.brokerages.push({ id: u(999) }); return gate(C2, u(999)) })()
  check("[adverse] a second tenant: the gate refuses the foreign offer and nothing is made", other.allowed === false && made() === 0, why(other))
  F.db.tables.users.push({ id: TC_OTHER, brokerage_id: u(999), user_type: "broker_owner", status: "active", deleted_at: null, platform_role: null, team_id: null })
  const submit = (seat: string | null) => { F.seat = seat; return quiet<any>(() => submitOfferToCompliance({ offerId: C2, userId: seat ?? AU })) }
  const foreign = await submit(TC_OTHER)
  check("[adverse] a second tenant's broker is refused at the door", foreign.success === false && /not in your brokerage|not found/i.test(foreign.error ?? "") && made() === 0, foreign)
  const expired = await submit(null)
  check("[adverse] an expired session is refused and nothing is made", expired.success === false && /Unauthorized/.test(expired.error ?? "") && made() === 0, expired)
  for (const [label, patch] of [["suspended account", () => { F.db.tables.users.find((x: Row) => x.id === AU).status = "suspended" }], ["deactivated agent seat", () => { F.db.tables.agents.find((x: Row) => x.id === AG).is_active = false }]] as const) {
    await chainWorld()
    patch()
    const revoked = await submit(AU)
    check(`[adverse] revoked access (${label}) is refused for the access and nothing is made`, revoked.success === false && /suspended|deactivated|not active|no longer|removed/i.test(revoked.error ?? "") && made() === 0, revoked)
  }
  await chainWorld()
  const allowed = await submit(AU)
  check("[control] the offer's own active agent passes the door (what stops it next is compliance's own reading, not access)", !/Unauthorized|Forbidden|suspended|deactivated|not in your brokerage/i.test(allowed.error ?? ""), allowed)
}

const LISTING_INDEX = "supabase/migrations/m1609-one-live-listing-side-deal-per-listing.sql"
/** m1609's partial index, as the in-memory database models it; the case below checks the SQL says the same. */
const liveListingSide = (t: Row) => !!t.listing_id && !t.deleted_at && ["seller", "dual"].includes(t.deal_type) && ["under_contract", "pending", "clear_to_close"].includes(t.status)
function withKeys(where = liveListingSide) {
  const { storage, auth, tables } = F.db
  F.db = memSupabase(tables, { unique: { transactions: [["brokerage_id", "offer_id"], ["brokerage_id", "listing_id"]] }, uniqueWhere: { "transactions:brokerage_id,listing_id": where } })
  F.db.storage = storage; F.db.auth = auth
}
const X = u(43)
async function twoOffersOnOneListing() {
  await chainWorld()
  for (const o of F.db.tables.offers) o.listing_id = L
  F.db.tables.offers.push({ ...F.db.tables.offers.find((o: Row) => o.id === C2), id: X, parent_offer_id: null, current_round: 1, offer_type: "standard" })
  F.db.tables.documents.push({ ...F.db.tables.documents[0], id: u(51), offer_id: X, metadata: { linked_offer_id: X } })
  F.db.tables.activities.push({ id: `ev-${X}`, brokerage_id: B, entity_type: "offer", entity_id: X, activity_type: PASSED_EVENT, status: "completed", created_at: "2027-03-02T12:00:00Z" })
}

async function section7() {
  await sec("7a one live listing-side deal", async () => {
  const sql = code(LISTING_INDEX) || (existsSync(join(ROOT, LISTING_INDEX)) ? readFileSync(join(ROOT, LISTING_INDEX), "utf8") : "")
  check("m1609 is the partial unique index on the listing side's live deal", /CREATE UNIQUE INDEX[^;]*\(brokerage_id, listing_id\)[^;]*listing_id IS NOT NULL[^;]*deleted_at IS NULL[^;]*deal_type IN \('seller', 'dual'\)[^;]*status IN \('under_contract', 'pending', 'clear_to_close'\)/.test(sql))
  PASSED_EVENT = (await load("lib/buyer-offer/offer-lifecycle.ts")).OFFER_AUDIT_EVENT?.COMPLIANCE_PASSED
  const { createTransactionFromOffer } = await load("lib/transactions/offer-bridge.ts")
  const make = (offerId: string) => createTransactionFromOffer({ offerId, brokerageId: B, contractDate: "2027-03-02", compliancePassedAt: "2027-03-02T12:00:00Z", contractTerms: {} }).catch((e: any) => ({ success: false, error: e.message, backupPosition: e.backupPosition }))
  await twoOffersOnOneListing(); withKeys()
  const both = await quiet<any>(() => Promise.all([make(C2), make(X)]))
  const deals = () => F.db.tables.transactions.filter((t: Row) => t.listing_id === L && !t.deleted_at)
  const lost = both.find((r: any) => r.success !== true)
  const heldOffer = F.db.tables.offers.find((o: Row) => (o.metadata?.backup?.position ?? 0) > 1)
  check("two signed offers on one listing at the same moment: one deal, the other held as backup 2 with the reason", deals().length === 1 && lost?.backupPosition === 2 && /held as backup position 2/.test(lost.error) && !!heldOffer && heldOffer.id !== deals()[0].offer_id, { n: deals().length, both })
  const two = await F.db.from("transactions").insert({ brokerage_id: B, listing_id: L, offer_id: u(870), deal_type: "buyer", status: "under_contract", deleted_at: null })
  check("an in-house deal keeps its buyer-side row beside the listing-side row", !two.error && deals().length === 2, two.error)
  const second = await F.db.from("transactions").insert({ brokerage_id: B, listing_id: L, offer_id: u(871), deal_type: "seller", status: "pending", deleted_at: null })
  check("[control] a second listing-side row is refused 23505", second.error?.code === "23505", second.error)
  for (const t of F.db.tables.transactions) t.status = "closed"
  const promoted = await quiet<any>(() => make(heldOffer?.id ?? X))
  check("after the first deal is closed the backup becomes a deal", promoted.success === true, promoted)

  })
  await sec("7b the backup's activity", async () => {
  // the backup is never written as accepted
  const accepted = (id: string) => F.db.tables.activities.filter((a: Row) => a.entity_id === id && /^Offer accepted/.test(String(a.title ?? "")))
  const heldRow = (id: string) => F.db.tables.activities.filter((a: Row) => a.entity_id === id && a.activity_type === "buyer.offer.backup.held")
  const submit = async () => { const { submitOfferToCompliance } = await load("app/actions/buyer-offer/submit-to-compliance.ts"); F.seat = AU; F.reviewerApproved = true; try { return await quiet<any>(() => submitOfferToCompliance({ offerId: X, userId: AU })) } finally { F.reviewerApproved = false } }
  await twoOffersOnOneListing()
  F.db.tables.transactions.push({ id: u(872), brokerage_id: B, listing_id: L, offer_id: C2, deal_type: "seller", status: "under_contract", deleted_at: null })
  const behind = await submit()
  check("a backup gets the backup activity and never 'Offer accepted'", behind.success === true && behind.backup_position === 2 && heldRow(X).length === 1 && accepted(X).length === 0, { behind, rows: F.db.tables.activities.map((a: Row) => a.title) })
  await twoOffersOnOneListing()
  // the winner that appears after the standing read, simulated: a row the read does not see and the index does
  F.db.tables.transactions.push({ id: u(873), brokerage_id: B, listing_id: L, offer_id: C2, deal_type: "seller", status: "lost", deleted_at: null })
  withKeys((t) => !!t.listing_id)
  const raced = await submit()
  check("losing the race at the insert rewrites that row as the backup activity", raced.success === true && raced.backup_position === 2 && heldRow(X).length === 1 && accepted(X).length === 0, { raced, rows: F.db.tables.activities.map((a: Row) => a.title) })

  })
  // RULE MOVED BY THE LEGAL LANE (00-CLEARANCE-MEMO § Spouse joinder): triggers by state, on the purchase agreement and counters, never the listing agreement
  await sec("7c the spouse", async () => {
    const { dispatchEsignPacket } = await load("lib/esign/dispatch-packet.ts")
    const seller = { name: "Rosalind Ferry", email: "rosalind@example.com", role: "seller" }
    const spouse = { name: "Marco Ferry", email: "marco@example.com", role: "spouse" }
    const send = async (state: string, marital: string | null, signers: Row[] = [seller], metadata: Row = {}, transactionType = "purchase") => {
      await packetWorld()
      // RULE MOVED BY THE RE-CHECK: marital status is the recorded fact, never contacts.marital_status
      Object.assign(F.db.tables.listings[0], { state, metadata: { ...(marital === "married" ? { spouse_joinder: { fact: "married", ...(signers.some((s) => s.role === "spouse") ? { spouse_name: "Marco Ferry", spouse_email: "marco@example.com" } : {}) } } : {}), ...metadata } })
      Object.assign(F.db.tables.contacts.find((c: Row) => c.id === SELLER)!, { first_name: "Rosalind", last_name: "Ferry", email: seller.email, marital_status: marital })
      workingProvider()
      const r = await quiet<any>(() => dispatchEsignPacket(F.db, { brokerageId: B, userId: AU, teamId: null, transactionType, listingId: L, propertyAddress: "14 Cedar Run", signers: signers as never, documents: [] }))
      F.esignChoice = null
      return { sent: r.ok === true && F.sends === 1, error: String(r.error ?? "") }
    }
    const fl = await send("FL", "married")
    check("a Florida homestead with no spouse is held, the seller's spouse named with the citation", !fl.sent && /spouse of Rosalind Ferry/.test(fl.error) && /art\. X/.test(fl.error) && !/counsel/.test(fl.error), fl)
    check("a Texas homestead with no spouse is held", !(await send("TX", "married")).sent)
    check("with the spouse added it goes to the provider", (await send("FL", "married", [seller, spouse])).sent)
    check("California community property held as separate, the fact recorded: sends", (await send("CA", "married", [seller], { spouse_joinder: { fact: "separate_property", stated_by: "Rosalind Ferry" } })).sent)
    check("[control] 'not the homestead' does nothing for California community property", !(await send("CA", "married", [seller], { spouse_joinder: { fact: "not_homestead" } })).sent)
    const oh = await send("OH", "married", [seller], { spouse_joinder: { fact: "not_homestead" } })
    check("an Ohio married seller is held whatever is stated, until the spouse signs the release", !oh.sent && /releases dower/.test(oh.error) && (await send("OH", "married", [seller, spouse])).sent, oh)
    check("an unlisted state imposes nothing, married or unknown", (await send("GA", "married")).sent && (await send("GA", null)).sent)
    for (const state of ["FL", "CA", "OH"]) {
      const unknown = await send(state, null)
      check(`${state}: unknown marital status is held to confirm`, !unknown.sent && /Confirm the seller's marital status/.test(unknown.error), unknown)
    }
    check("an unverified row is enforced and says counsel has not confirmed it", /not yet confirmed by counsel/.test((await send("LA", "married")).error))
    check("the listing agreement itself is never held", (await send("FL", "married", [seller], {}, "listing")).sent)
    const agent = async (state: string, marital: string | null, fact: string) => {
      await send(state, marital)
      F.db.tables.users.find((x: Row) => x.id === OTHER)!.user_type = "agent"
      F.seat = OTHER // the listing's own agent
      const { attestSpouseJoinderAction } = await load("app/actions/listings-kernel.ts")
      const r = await quiet<any>(() => attestSpouseJoinderAction({ listingId: L, fact }))
      return { r, kept: F.db.tables.listings[0].metadata?.spouse_joinder, status: F.db.tables.contacts.find((c: Row) => c.id === SELLER)!.marital_status }
    }
    const said = await agent("FL", "married", "not_homestead")
    check("the record names the fact, who stated it, who took it down and when", said.r.success === true && said.kept?.fact === "not_homestead" && said.kept?.stated_by === "Rosalind Ferry" && said.kept?.attested_by === OTHER && !!said.kept?.at, said)
    const ohio = await agent("OH", "married", "unmarried")
    check("an attestation is refused for a married seller in a dower state and nothing is changed", ohio.r.success === false && /releases dower/.test(ohio.r.error) && ohio.kept?.fact === "married", ohio)
    const filled = await agent("OH", null, "unmarried")
    check("[control] an unknown status can be recorded as not married there, and the next send goes", filled.r.success === true && filled.kept?.fact === "unmarried", filled)
  })
  await sec("7d party names", async () => {
  const { dispatchEsignPacket } = await load("lib/esign/dispatch-packet.ts")
  // names
  const S = await load("scripts/wave160-pilot-a-packet.ts")
  const { fillPdfForm } = await load("lib/forms/pdf-form-fill.ts")
  const named = async (field: string, signers: string[]) => {
    const files = await packetWorld()
    const blank = await S.sampleForm("Offer (sample)", [S.OFFER_FIELDS[0]])
    files.set("brokerage-forms/n.pdf", (await fillPdfForm(blank, [{ name: "Buyer Name", value: field }])).bytes)
    F.esignAsked = 0
    await quiet<any>(() => dispatchEsignPacket(F.db, { brokerageId: B, userId: AU, teamId: null, transactionType: "purchase", propertyAddress: "x", signers: signers.map((name, i) => ({ name, email: `p${i}@example.com`, role: "buyer" })), documents: [{ name: "Offer", storagePath: "n.pdf" }] }))
    return F.esignAsked === 1
  }
  check("'Morgan, Aisha' and 'Aisha and Sam Morgan' match their signers", (await named("Morgan, Aisha", ["Aisha Morgan"])) && (await named("Aisha and Sam Morgan", ["Aisha Morgan", "Sam Morgan"])))
  check("[control] a real mismatch still holds", !(await named("Morgan, Alicia", ["Aisha Morgan"])) && !(await named("Aisha and Sam Morgan", ["Aisha Morgan"])))

  })
  await sec("7e the counter's signers", async () => {
  // counter signers
  const { recordSellerSignedCounter } = await load("app/actions/buyer-offer/record-seller-signed-counter.ts")
  const counter = async (names?: string[]) => {
    await chainWorld(); F.seat = AU
    const before = F.db.tables.offers.length
    const r = await quiet<any>(() => recordSellerSignedCounter({ parentOfferId: C2, raiserUserId: AU, source: "external", terms: { counterPrice: 403000 }, sellerSignedDocumentUrl: "brokerage/x.pdf", sellerSignerNames: names }))
    return { r, made: F.db.tables.offers.length - before, row: F.db.tables.offers.find((o: Row) => o.id === r.counterOfferId) }
  }
  const nobody = await counter()
  check("a counter with no seller signer named is refused with the reason and nothing is recorded", nobody.r.success === false && /Name everyone who signed/.test(nobody.r.error) && nobody.made === 0, nobody.r)
  const signedBy2 = await counter(["Devon Kirk", "Lee Kirk"])
  check("[control] named signers, co-seller and spouse, are recorded on the counter", signedBy2.r.success === true && JSON.stringify(signedBy2.row?.metadata?.seller_counter_signer?.names) === '["Devon Kirk","Lee Kirk"]', signedBy2)
  check("the Record counter button asks for the signers and passes them", /sellerSignerNames,/.test(code("app/components/offer/offer-agent-actions.tsx")) && /Who signed this counter/.test(code("app/components/offer/offer-agent-actions.tsx")))

  })
  await sec("7f keys, notice size, signed time, expiration", async () => {
  // keys, notice size, signed time, expiration
  const route = await load("app/api/webhooks/docusign/route.ts")
  const { NextRequest } = await import("next/server")
  const body = JSON.stringify({ event: "envelope-sent", data: { envelopeId: "env-keys", envelopeSummary: { status: "sent" } } })
  const post = async (secrets: string, key: string, raw = body) => { process.env.DOCUSIGN_WEBHOOK_SECRET = secrets; return quiet<any>(() => route.POST(new NextRequest("https://app.invalid/api/webhooks/docusign", { method: "POST", headers: { "x-docusign-signature-1": createHmac("sha256", key).update(raw).digest("base64") }, body: raw }))) }
  await packetWorld()
  check("old key and new key both verify while both are listed", (await post("old-key, new-key", "old-key")).status !== 401 && (await post("old-key, new-key", "new-key")).status !== 401)
  check("a removed key is refused", (await post("new-key", "old-key")).status === 401)
  const big = await post("new-key", "new-key", JSON.stringify({ pad: "x".repeat(4_100_000) }))
  check("a notice carrying documents is refused 413 and says to turn off Include Documents", big.status === 413 && /turn off Include Documents in Connect/.test(await big.text()), big.status)

  const lateWith = async (signedAt: string | null) => {
    await chainWorld({ status: "submitted", buyer_signed_at: null, fully_signed_contract_received_at: null, compliance_passed_at: null, seller_response_type: null, esign_status: "sent", provider_envelope_id: "env-time", response_deadline: "2026-01-02T00:00:00Z" })
    F.provider = { providerName: "docusign", provider: { getSignatureStatus: async () => ({ success: true, lastSignedAt: signedAt }) } }
    const { finalizeVoiceCockpitPacket } = await load("lib/esign-webhooks/finalize-packet.ts")
    await quiet<any>(() => finalizeVoiceCockpitPacket(F.db, "env-time", "docusign"))
    return F.db.tables.offers.find((o: Row) => o.id === C2)!
  }
  check("signed before the deadline, notice arriving after it: the contract forms", (await lateWith("2026-01-01T23:00:00Z")).status === "accepted")
  check("[control] signed after the deadline: no contract", (await lateWith("2026-01-02T01:00:00Z")).status !== "accepted")

  const { DocusignProvider } = await load("lib/integrations/providers/docusign-provider.ts")
  const sent = docusignMock({ bytes: new Uint8Array([1]) })
  const provider = new DocusignProvider({ apiKey: "mock-token", profileId: "mock-account", baseUri: "https://demo.docusign.net" })
  const signBy = new Date(Date.now() + 2.5 * 86_400_000).toISOString()
  const request = { externalTransactionId: ENVELOPE, documentId: O, signers: [{ name: "Aisha Morgan", email: "aisha@example.com", role: "buyer" }], signBy }
  await provider.sendForSignature(request)
  await provider.prepareEmbeddedSend(request, "https://app.invalid/return")
  const expiries = sent.filter((s) => s.body?.notification).map((s) => s.body.notification.expirations)
  check("the envelope expires with the offer deadline on both send paths", expiries.length === 2 && expiries.every((e) => e.expireEnabled === "true" && e.expireAfter === "3"), expiries)
  F.connector = async () => ({ ok: true, status: 200, data: { signers: [{ status: "completed", signedDateTime: "2026-01-01T10:00:00Z" }, { status: "completed", signedDateTime: "2026-01-01T12:00:00Z" }] } })
  const status = await provider.getSignatureStatus(ENVELOPE)
  check("the signed time is the last recipient's signedDateTime", status.lastSignedAt === "2026-01-01T12:00:00.000Z", status)
  })
}

async function section8() {
  const seller = () => F.db.tables.contacts.find((c: Row) => c.id === SELLER)!
  const world8 = async (marital = "single", metadata: Row = { seller_parties: [{ name: "Rosalind Ferry", role: "seller" }, { name: "Lee Ferry", role: "co_seller" }] }) => {
    metadata = { spouse_joinder: { fact: marital === "married" ? "married" : "unmarried" }, ...metadata }
    await chainWorld()
    for (const o of F.db.tables.offers) o.listing_id = L
    Object.assign(seller(), { first_name: "Rosalind", last_name: "Ferry", marital_status: marital })
    F.db.tables.listings[0].metadata = metadata
  }
  const record = async (names: string[]) => {
    const { recordSellerSignedCounter } = await load("app/actions/buyer-offer/record-seller-signed-counter.ts")
    F.seat = AU
    const before = F.db.tables.offers.length
    const r = await quiet<any>(() => recordSellerSignedCounter({ parentOfferId: C2, raiserUserId: AU, source: "external", terms: { counterPrice: 403000 }, sellerSignedDocumentUrl: "brokerage/x.pdf", sellerSignerNames: names }))
    return { r, made: F.db.tables.offers.length - before }
  }
  await sec("8a every seller and co-seller signs a counter", async () => {
    await world8()
    const short = await record(["Rosalind Ferry"])
    check("a seller counter without the co-seller is refused, the co-seller named, nothing recorded", short.r.success === false && /missing the signature of Lee Ferry/.test(short.r.error) && short.made === 0, short.r)
    await world8()
    const all = await record(["Ferry, Rosalind", "Lee Ferry"])
    check("[control] with every seller it is recorded", all.r.success === true && all.made === 1, all.r)
    await world8("married")
    const wed = await record(["Rosalind Ferry", "Lee Ferry"])
    check("a married seller's counter without the spouse is refused", wed.r.success === false && /spouse of Rosalind Ferry/.test(wed.r.error) && wed.made === 0, wed.r)
  })
  await sec("8b the counter becomes a deal only with every party", async () => {
    await world8()
    const head = () => F.db.tables.offers.find((o: Row) => o.id === C2)!
    const owed = async () => (await gate(C2)).refusals.filter((x: any) => x.requirement === "required_signers").map((x: any) => x.message).join(" ")
    check("the gate refuses while the co-seller has not signed the final counter", /seller signature missing from Lee Ferry/.test(await owed()), await owed())
    head().metadata = { seller_counter_signer: { names: ["Rosalind Ferry", "Lee Ferry"] } }
    check("[control] both sellers on record: no signer refusal", (await owed()) === "", await owed())
    const buyer = F.db.tables.contacts.find((c: Row) => c.id === BUYER)!
    Object.assign(buyer, { first_name: "Aisha", last_name: "Morgan" })
    F.db.tables.offers.find((o: Row) => o.id === O)!.metadata = { buyer_parties: [`${buyer.first_name} ${buyer.last_name}`, "Sam Morgan"] }
    check("a buyer counter without the co-buyer is refused by the gate, the co-buyer named", /buyer signature missing from Sam Morgan/.test(await owed()), await owed())
    head().metadata.buyer_parties = [`${buyer.first_name} ${buyer.last_name}`, "Sam Morgan"]
    check("[control] the co-buyer signed: allowed past the signer rule", (await owed()) === "", await owed())
    head().metadata = { seller_counter_signer: { names: ["Rosalind Ferry", "Lee Ferry"] } }
    const { submitForSignature } = await load("app/actions/buyer-offer/submit-for-signature.ts")
    F.seat = AU
    const sent = await quiet<any>(() => submitForSignature({ offerId: C2, signers: [{ name: `${buyer.first_name} ${buyer.last_name}`, email: "b@example.com", role: "buyer" }] }))
    check("a buyer counter sent without the co-buyer is refused before the provider", sent.success === false && /missing the buyer signer Sam Morgan/.test(sent.error), sent)
  })
}

async function section9() {
  const contact = () => F.db.tables.contacts.find((c: Row) => c.id === SELLER)!
  const seller = { name: "Rosalind Ferry", email: "rosalind@example.com", role: "seller" }
  const setup = async (state: string, metadata: Row, listing: Row = {}) => {
    await packetWorld()
    Object.assign(F.db.tables.listings[0], { state, metadata, ...listing })
    Object.assign(contact(), { first_name: "Rosalind", last_name: "Ferry", email: seller.email })
  }
  const send = async () => {
    const { dispatchEsignPacket } = await load("lib/esign/dispatch-packet.ts")
    F.esignAsked = 0
    const r = await quiet<any>(() => dispatchEsignPacket(F.db, { brokerageId: B, userId: AU, teamId: null, transactionType: "purchase", listingId: L, propertyAddress: "14 Cedar Run", signers: [seller] as never, documents: [] }))
    return { sent: F.esignAsked === 1, error: String(r.error ?? "") }
  }
  const attest = async (fact: string, more: Row = {}) => {
    F.db.tables.users.find((x: Row) => x.id === OTHER)!.user_type = "agent"
    F.seat = OTHER
    const { attestSpouseJoinderAction } = await load("app/actions/listings-kernel.ts")
    return quiet<any>(() => attestSpouseJoinderAction({ listingId: L, fact, ...more }))
  }
  await sec("9a a modelled marital status never opens the gate", async () => {
    await setup("FL", {})
    contact().marital_status = "single" // as enrichment writes it
    const r = await send()
    check("a modelled 'single' on a Florida homestead seller is held to confirm", !r.sent && /Confirm the seller's marital status/.test(r.error), r)
    check("[control] the same fact recorded by a person sends", (await attest("unmarried")).success === true && (await send()).sent)
  })
  await sec("9b a listing with no seller contact record", async () => {
    await setup("OH", {}, { seller_contact_id: null })
    const held = await send()
    const said = await attest("unmarried", { statedBy: "Rosalind Ferry" })
    check("an Ohio listing with no seller contact is held, then cleared by the fact recorded on the listing", !held.sent && said.success === true && (await send()).sent, { held, said })
  })
  await sec("9c the spouse signs the papers", async () => {
    await setup("FL", {})
    const short = await attest("married")
    const said = await attest("married", { spouseName: "Marco Ferry", spouseEmail: "marco@example.com" })
    check("'married' needs the spouse's name and email", short.success === false && said.success === true, { short, said })
    const { withSpouseSigner } = await load("lib/esign/dispatch-packet.ts")
    const packet = await quiet<any>(() => withSpouseSigner(F.db, { brokerageId: B, userId: AU, teamId: null, transactionType: "purchase", listingId: L, propertyAddress: "14 Cedar Run", signers: [seller], documents: [{ name: "Offer", storagePath: "o.pdf" }] }))
    const spouse = packet.input?.signers.find((s: Row) => s.role === "spouse")
    const tabs = (packet.input?.tags ?? []).filter((t: Row) => t.role === "spouse")
    check("the named spouse is added as a signer with a signature page and its blocks", spouse?.name === "Marco Ferry" && packet.input.documents.length === 2 && tabs.length === 2 && (await send()).sent, packet)
    const listingOnly = await quiet<any>(() => withSpouseSigner(F.db, { brokerageId: B, userId: AU, teamId: null, transactionType: "listing", listingId: L, propertyAddress: "x", signers: [seller], documents: [] }))
    check("[control] the listing agreement is left as it was", listingOnly.input.signers.length === 1)
    const world = async () => {
      await chainWorld()
      for (const o of F.db.tables.offers) o.listing_id = L
      Object.assign(contact(), { first_name: "Rosalind", last_name: "Ferry" })
      Object.assign(F.db.tables.listings[0], { state: "FL", metadata: { spouse_joinder: { fact: "married", spouse_name: "Marco Ferry", spouse_email: "marco@example.com" } } })
    }
    const record = async (names: string[]) => {
      const { recordSellerSignedCounter } = await load("app/actions/buyer-offer/record-seller-signed-counter.ts")
      F.seat = AU
      return quiet<any>(() => recordSellerSignedCounter({ parentOfferId: C2, raiserUserId: AU, source: "external", terms: { counterPrice: 403000 }, sellerSignedDocumentUrl: "brokerage/x.pdf", sellerSignerNames: names }))
    }
    await world()
    const without = await record(["Rosalind Ferry"])
    await world()
    const both = await record(["Rosalind Ferry", "Marco Ferry"])
    check("a counter without the named spouse is refused by name, with them it is recorded", without.success === false && /Marco Ferry/.test(without.error) && both.success === true, { without, both })
    await world()
    F.db.tables.listings[0].metadata = { spouse_joinder: { fact: "unmarried" } }
    F.db.tables.documents[0].signature_completeness.signatures.push({ signer_role: "spouse", signed: false })
    const owed = (await gate(C2)).refusals.find((x: any) => x.requirement === "required_signers")?.message ?? ""
    check("a blank spouse block on the counter paper holds the deal", /spouse's signature block on this paper is blank/.test(owed), owed)
  })
  await sec("9d Arkansas carries both triggers", async () => {
    const { SPOUSAL_JOINDER_STATES } = await load("lib/compliance/signature-completeness.ts")
    const ar = SPOUSAL_JOINDER_STATES.AR
    // RULE MOVED BY THE LEGAL LANE: verified 2026-12-30, cited §§ 18-12-402 and 18-12-403
    check("dower decides, both statutes are cited as verified, with the source date and the acknowledgment note", ar.trigger === "dower" && ar.also?.trigger === "homestead" && /18-12-403/.test(ar.also.citation) && /18-12-402/.test(ar.citation) && ar.verified === true && /2026-12-30/.test(ar.read ?? "") && /does not satisfy/.test(ar.note ?? ""), ar)
    await setup("AR", { spouse_joinder: { fact: "married" } })
    const r = await send()
    check("an Arkansas married seller is held, and 'not the homestead' is refused", !r.sent && /18-12-402 and Ark\. Code § 18-12-403/.test(r.error) && /does not satisfy/.test(r.error) && (await attest("not_homestead")).success === false, r)
  })
}

async function section10() {
  const { signatureRoleOf } = await load("lib/esign/addendum-signature-rules.ts")
  const review = async (state: string, fact: string | null, opts: { listing?: boolean } = {}) => {
    await chainWorld()
    Object.assign(F.db.tables.listings[0], { state, seller_contact_id: SELLER, metadata: fact ? { spouse_joinder: { fact, spouse_name: "Marco Ferry", spouse_email: "marco@example.com" } } : {} })
    Object.assign(F.db.tables.contacts.find((c: Row) => c.id === SELLER)!, { first_name: "Rosalind", last_name: "Ferry", email: "rosalind@example.com" })
    const txn = u(960)
    F.db.tables.transactions = [{ id: txn, brokerage_id: B, agent_id: F.db.tables.offers[0].agent_id, buyer_contact_id: null, seller_contact_id: SELLER, listing_id: opts.listing === false ? null : L, property_state: state, property_address: "14 Cedar Run" }]
    F.db.tables.transaction_participants = []
    F.db.tables.contract_term_versions = [{ id: u(962), brokerage_id: B, transaction_id: txn, root_offer_id: null, offer_id: null, document_id: null, source: "offer", status: "executed", terms: { purchase_price: 403000 }, executed_at: "2027-03-01T00:00:00Z", evidence: {}, version_no: 1, created_at: "2027-03-01T00:00:00Z" }, { id: u(961), brokerage_id: B, transaction_id: txn, root_offer_id: null, offer_id: null, document_id: null, source: "amendment", status: "proposed", terms: {}, evidence: {}, version_no: 2 }]
    const { reviewAddendumSignatures } = await load("lib/esign/addendum-signature-request.ts")
    const r = await quiet<any>(() => reviewAddendumSignatures(F.db, { userId: AU, brokerageId: B, userType: "broker", teamId: null }, { versionId: u(961) }, { governing: null, esignChoice: async () => ({ ok: true, kind: "manual", providerName: "manual" }) } as never))
    return { r, names: (r.plan?.recipients ?? []).map((x: Row) => `${x.name}:${x.role}`), holds: (r.plan?.blockers ?? []).filter((b: Row) => b.code === "spouse_joinder").map((b: Row) => String(b.message)) }
  }
  await sec("10a an amendment's signer plan carries the spouse", async () => {
    const fl = await review("FL", "married"), oh = await review("OH", "married")
    check("a Florida homestead and an Ohio dower amendment list the spouse before approval", [fl, oh].every((x) => x.names.includes("Marco Ferry:spouse") && x.holds.length === 0), { fl, oh })
    const single = await review("FL", "unmarried"), none = await review("CO", null), unsure = await review("FL", null)
    check("[control] 'not married' adds nobody, a state with no spouse rule is unaffected, an unrecorded status is held by name", single.names.length > 0 && !single.names.some((n: string) => /spouse/.test(n)) && single.holds.length === 0 && none.holds.length === 0 && !none.names.some((n: string) => /spouse/.test(n)) && /Confirm the seller's marital status/.test(unsure.holds[0] ?? ""), { single, none, unsure })
  })
  await sec("10b an amendment with no listing", async () => {
    const viaTxn = await review("FL", "married"), lost = await review("FL", "married", { listing: false }), elsewhere = await review("CO", null, { listing: false })
    check("the listing is resolved through the transaction; without one a joinder state is held with a named reason and others pass", viaTxn.names.includes("Marco Ferry:spouse") && /not linked to a listing.*FL law/.test(lost.holds[0] ?? "") && elsewhere.holds.length === 0, { viaTxn, lost, elsewhere })
  })
  await sec("10c the held offer sends the spouse the signed paper through the offer send", async () => {
    const src = code("app/actions/buyer-offer/submit-for-signature.ts")
    // RULE MOVED BY THE RE-CHECK (r12): the send's envelope lives on the request path the completion loop resolves (section 12 runs it)
    check("the spouse-only send keeps the accepted offer's status and envelope, and records its own signature request", /documents:\s+spouseSend \? \[/.test(src) && src.indexOf("if (spouseOnly) return { success: true") < src.indexOf("activity_type: OFFER_EVENT.SIGNATURE_REQUESTED") && /openSpouseSignatureRequest\(/.test(src) && !/spouse_signature_request\b\s*[:=]/.test(src))
    check("the page's button is that send, naming the document", /submitForSignature\(\{ offerId, spouseDocumentId: documentId, signers: \[\{ name, email, role: "spouse" \}\] \}\)/.test(code("app/crm/contacts/[contactId]/offers/[offerId]/offer-actions-bar.tsx")))
  })
}

async function section11() {
  const email = { s: "rosalind@example.com", p: "marco@example.com" }
  const setup = async () => {
    await chainWorld()
    const txn = u(960), rid = u(970)
    const recipients = [{ order: 1, side: "seller", role: "seller", name: "Rosalind Ferry", email: email.s, kind: "party_signature" }, { order: 1, side: "seller", role: "spouse", name: "Marco Ferry", email: email.p, kind: "party_signature" }]
    F.db.tables.transactions = [{ id: txn, brokerage_id: B, agent_id: F.db.tables.offers[0].agent_id, listing_id: L, property_state: "FL" }]
    F.db.tables.contract_term_versions = [{ id: u(961), brokerage_id: B, transaction_id: txn, source: "amendment", status: "proposed", terms: {}, evidence: {}, version_no: 2 }]
    F.db.tables.signature_requests = [{ id: rid, brokerage_id: B, transaction_id: txn, contract_term_version_id: u(961), request_status: "sent", provider_envelope_id: "ENV-SP", contact_id: null, all_parties: { recipients, required: recipients.map((r) => ({ side: r.side, role: r.role, route: "envelope", email: r.email })), routed: [] }, evidence: { provider: "docusign", kind: "amendment" }, created_at: "2027-03-01T00:00:00Z" }]
    F.db.tables.documents = []
    const box = { stored: 0, executed: 0, signals: [] as string[], signed: [email.s] }
    const deps = {
      provider: async () => ({
        getSignatureStatus: async () => ({ success: true, total: 2, signed: box.signed.length, pending: 2 - box.signed.length, percentComplete: box.signed.length * 50 }),
        syncDocuments: async () => ({ success: true, documents: [{ externalDocumentId: "combined", documentName: "Signed.pdf", isSigned: box.signed.length === 2, url: "https://p/x.pdf", signers: box.signed.map((e) => ({ email: e, signedAt: "2027-03-02T00:00:00Z" })) }] }),
      }),
      fetchBytes: async () => ({ ok: true, bytes: new Uint8Array([1, 2, 3]) }),
      storeSignedCopy: async (svc: any) => { box.stored++; const id = u(980); svc.tables.documents.push({ id, brokerage_id: B, signature_completeness: null }); return { ok: true, documentId: id } },
      recordExecuted: async () => { box.executed++; return { ok: true, id: u(981), versionNo: 2 } },
      signal: async (i: Row) => { box.signals.push(String(i.message)); return { ok: true } }, event: async () => ({}),
    }
    const mod = await load("lib/esign/addendum-signature-request.ts")
    const sync = (brokerageId: string = B) => quiet<any>(() => mod.syncAddendumSignatureRequest(F.db, { brokerageId, envelopeId: "ENV-SP", source: "webhook" }, deps))
    const event = (name: string) => quiet<any>(() => mod.applyAddendumProviderEvent(F.db, { brokerageId: B, envelopeId: "ENV-SP", provider: "docusign", event: name, status: name }, deps))
    return { box, sync, event, row: () => F.db.tables.signature_requests[0] }
  }
  await sec("11a the spouse signs last", async () => {
    const w = await setup()
    const partial = await w.sync()
    check("[control] with the spouse unsigned the request is partly signed and nothing is executed or stored", partial.executed === false && w.row().request_status === "partially_signed" && w.box.executed === 0 && w.box.stored === 0, partial)
    w.box.signed = [email.s, email.p]
    const done = await w.sync()
    check("when the spouse signs, the addendum is executed once with one stored copy", done.executed === true && w.row().request_status === "completed" && w.box.executed === 1 && w.box.stored === 1, done)
    const again = await w.sync()
    check("a duplicate completion keeps one copy and records nothing twice", again.noop === true && w.box.executed === 1 && w.box.stored === 1, again)
  })
  await sec("11b the spouse declines", async () => {
    const w = await setup()
    await w.sync()
    await w.event("envelope-declined")
    const { describeAddendumRequest } = await load("lib/esign/addendum-signature-rules.ts")
    const shown = describeAddendumRequest(w.row().request_status, w.row().evidence).detail
    check("the declined request is held with the spouse named, and nothing is executed", w.row().request_status === "declined" && /Not signed: Marco Ferry \(spouse\)\./.test(shown) && !/Rosalind/.test(shown) && /not signed: Marco Ferry/.test(w.box.signals.join()) && w.box.executed === 0, { shown, signals: w.box.signals })
    const c = await setup()
    await c.event("envelope-delivered")
    check("[control] a delivery notice stops nothing and names nobody", c.row().request_status === "sent" && !c.row().evidence.unsigned, c.row())
  })
  await sec("11c another brokerage's envelope", async () => {
    const w = await setup()
    w.box.signed = [email.s, email.p]
    const theirs = await w.sync(u(2))
    check("another brokerage cannot complete it", theirs.ok === false && /no addendum signature request matches/.test(theirs.reason) && w.row().request_status === "sent" && w.box.stored === 0, theirs)
    check("[control] its own brokerage does", (await w.sync()).executed === true)
  })
  await sec("11d both provider webhooks reach that path", async () => {
    const routes = ["docusign", "skyslope"].map((n) => code(`app/api/webhooks/${n}/route.ts`))
    check("DocuSign and SkySlope completions and declines go through the shared gate", routes.every((r) => /evaluateEnvelopeExecution\(/.test(r) && /recordEnvelopeTerminalState\(/.test(r)) && /isAddendumEnvelope\(supabase, input\.brokerageId, envelopeId\)/.test(code("lib/forms/esign-execution-loop.ts")))
  })
}

async function section12() {
  const PAPER = u(990), URL0 = `https://x.supabase.co/storage/v1/object/sign/documents/b/c/signed.pdf?token=t`
  const married = { spouse_joinder: { fact: "married", spouse_name: "Marco Ferry", spouse_email: "marco@example.com" } }
  const offer = () => F.db.tables.offers.find((o: Row) => o.id === C2)!
  const setup = async (state: string | null = "OH") => {
    await chainWorld({ buyer_commission_acknowledged_at: "2027-03-01T00:00:00Z", listing_id: L, response_deadline: "2026-01-01T00:00:00Z" })
    for (const o of F.db.tables.offers) o.listing_id = L
    Object.assign(F.db.tables.listings[0], { state, seller_contact_id: SELLER, metadata: married })
    Object.assign(F.db.tables.contacts.find((c: Row) => c.id === SELLER)!, { first_name: "Rosalind", last_name: "Ferry" })
    F.db.tables.documents[0].signature_completeness = signedBy(["buyer", true], ["seller", true, "Rosalind Ferry"])
    F.db.tables.documents.push({ id: PAPER, brokerage_id: B, storage_url: URL0, metadata: { linked_offer_id: C2, file_name: "Signed contract.pdf" }, signature_completeness: signedBy(["seller", true, "Rosalind Ferry"]) })
    F.db.tables.signature_requests = []
    workingProvider()
    const { submitForSignature } = await load("app/actions/buyer-offer/submit-for-signature.ts")
    return (over: Row = {}) => quiet<any>(() => submitForSignature({ offerId: C2, spouseDocumentId: PAPER, signers: [{ name: "Marco Ferry", email: "Marco@example.com", role: "spouse" }], ...over }))
  }
  const gap = async () => { const sc = await load("lib/compliance/signature-completeness.ts"); return (await sc.counterSignerGap(F.db, { brokerageId: B, offerId: C2 })).gap as string | null }
  await sec("12a who may send the spouse, what, and when", async () => {
    const refused = async (label: string, mutate: () => void, over: Row = {}, want = /./) => {
      const send = await setup(); mutate()
      const r = await send(over)
      check(label, r.success === false && want.test(String(r.error)) && F.envelopes === 0 && F.db.tables.signature_requests.length === 0, r)
    }
    await refused("an agent outside the offer's team is refused", () => { F.seat = OTHER })
    await refused("a revoked seat is refused", () => { F.db.tables.users.find((x: Row) => x.id === AU)!.status = "suspended" })
    await refused("an email that is not the recorded spouse's is refused", () => {}, { signers: [{ name: "Marco Ferry", email: "z@evil.example", role: "spouse" }] }, /not the spouse recorded/)
    await refused("an offer that is not accepted is refused", () => { offer().status = "countered" }, {}, /accepted/)
    await refused("no named document, no send (never 'the latest')", () => {}, { spouseDocumentId: undefined }, /signed contract filed on this offer/)
    await refused("another offer's document is refused", () => { F.db.tables.documents.find((d: Row) => d.id === PAPER)!.metadata.linked_offer_id = O }, {}, /signed contract filed on this offer/)
    const send = await setup()
    const r = await send()
    const row = F.db.tables.signature_requests[0]
    check("[control] the offer's agent sends the recorded spouse the named contract, after the response deadline, on the signature-request path", r.success === true && F.envelopes === 1 && row?.request_status !== "failed" && row?.provider_envelope_id === "ENV-SPOUSE-1" && row?.evidence?.kind === "spouse_joinder" && !offer().provider_envelope_id, { r, row })
    const again = await send()
    check("a second send while one is out is refused", again.success === false && /already has this out/.test(again.error) && F.envelopes === 1, again)
  })
  await sec("12b the spouse's envelope comes back", async () => {
    const send = await setup()
    await send()
    check("[control] before the spouse signs the deal is held, naming him", /Marco Ferry/.test((await gap()) ?? ""), await gap())
    const L2 = await load("lib/forms/esign-execution-loop.ts")
    const M = await load("lib/esign/addendum-signature-request.ts")
    check("the completion loop resolves the spouse's envelope to its brokerage and request", (await L2.resolveEnvelopeBrokerageId(F.db, "ENV-SPOUSE-1")) === B && (await M.isAddendumEnvelope(F.db, B, "ENV-SPOUSE-1")) === true)
    F.db.storage = { from: () => ({ upload: async () => ({ error: null }), createSignedUrl: async () => ({ data: { signedUrl: URL0 }, error: null }) }) }
    const deps = {
      provider: async () => ({
        getSignatureStatus: async () => ({ success: true, total: 1, signed: 1, pending: 0, percentComplete: 100 }),
        syncDocuments: async () => ({ success: true, documents: [{ externalDocumentId: "combined", documentName: "Signed.pdf", isSigned: true, url: "https://p/x.pdf", signers: [{ email: "marco@example.com", signedAt: "2027-03-03T00:00:00Z" }] }] }),
      }),
      fetchBytes: async () => ({ ok: true, bytes: new Uint8Array([4, 5]) }), signal: async () => ({ ok: true }), event: async () => ({}),
    }
    const sync = (brokerageId: string = B) => quiet<any>(() => M.syncAddendumSignatureRequest(F.db, { brokerageId, envelopeId: "ENV-SPOUSE-1", source: "webhook" }, deps))
    const copies = () => F.db.tables.documents.filter((d: Row) => d.metadata?.spouse_joinder)
    const theirs = await sync(u(2))
    check("another brokerage cannot complete it", theirs.ok === false && copies().length === 0, theirs)
    const done = await sync()
    check("the spouse's completion stores one signed copy on the offer and clears the hold", done.executed === true && copies().length === 1 && copies()[0].metadata.linked_offer_id === C2 && copies()[0].document_type === "spouse_joinder_signature" && (await gap()) === null, { done, gap: await gap(), copies: copies() })
    const again = await sync()
    check("a duplicate completion keeps one copy", again.noop === true && again.executed === true && copies().length === 1, again)
    F.esignChoice = null
  })
  await sec("12c an original accepted as written, and a state nobody recorded", async () => {
    await setup("FL")
    Object.assign(offer(), { parent_offer_id: null })
    check("an original offer accepted as written is held by the one creation gate, naming the spouse", /required_signers[^|]*Marco Ferry/.test(why(await gate(C2))), why(await gate(C2)))
    F.db.tables.listings[0].metadata = { spouse_joinder: { fact: "unmarried" } }
    check("[control] an unmarried seller's original offer owes no spouse", !/required_signers/.test(why(await gate(C2))), why(await gate(C2)))
    const { spousalJoinderHold } = await load("lib/compliance/signature-completeness.ts")
    const hold = (state: string | null) => spousalJoinderHold({ state, sellers: ["Rosalind Ferry"], signers: [], attestation: null })
    check("a missing or unrecognised state is held as unknown", ["Fla.", "", null, "ZZ"].every((s) => /^Property state unknown/.test(hold(s) ?? "")), ["Fla.", "", null, "ZZ"].map(hold))
    check("[control] 'Florida' reads as FL and Colorado has no rule", /FL/.test(hold("Florida") ?? "") && /FL/.test(hold("FL") ?? "") && hold("CO") === null)
    F.esignChoice = null
  })
  await sec("12e the spouse's page is added to the packet with the state's own term", async () => {
    const { withSpouseSigner } = await load("lib/esign/dispatch-packet.ts")
    const sc = await load("lib/compliance/signature-completeness.ts")
    const { PDFDocument } = await import("pdf-lib")
    const seen: string[] = []
    for (const state of ["FL", "OH", "AR", "CA"]) {
      await setup(state)
      const files: Uint8Array[] = []
      F.db.storage = { from: () => ({ upload: async (_p: string, body: Uint8Array) => { files.push(body); return { data: {}, error: null } } }) }
      const r = await quiet<any>(() => withSpouseSigner(F.db, { brokerageId: B, userId: AU, teamId: null, transactionType: "purchase", listingId: L, recordId: C2, propertyAddress: "14 Cedar Run", signers: [{ name: "Marco Ferry", email: "marco@example.com", role: "spouse" }], documents: [{ name: "Signed contract", url: URL0 }] }))
      seen.push(r.ok && files.length === 1 ? `${(await PDFDocument.load(files[0])).getPageCount()} ${sc.spouseJoinderTerm(state).title} ${r.input.documents.length}` : String(r.error))
    }
    check("one page per state joins the packet, each state with its own term", seen.every((t) => t.startsWith("1 ") && t.endsWith(" 2")) && new Set(seen).size === 4 && /Release of dower 2$/.test(seen[1]), seen)
    F.esignChoice = null
  })
  await sec("12d the screen: held disables Submit; a stopped request names who has not signed", async () => {
    check("a held offer disables Submit", /&& !state\.blocked_by\b/.test(code("app/components/offer/offer-agent-actions.tsx")))
    const { describeAddendumRequest } = await load("lib/esign/addendum-signature-rules.ts")
    check("expired and failed requests name who has not signed", ["expired", "failed"].every((s) => /Not signed: Marco Ferry \(spouse\)\./.test(describeAddendumRequest(s, { unsigned: ["Marco Ferry (spouse)"] }).detail)))
    const submit = code("app/actions/buyer-offer/submit-to-compliance.ts")
    check("'accepted — under contract' is written only after the creator returned", submit.indexOf("createTransactionFromOffer({") > 0 && submit.indexOf("createTransactionFromOffer({") < submit.indexOf("Offer accepted — under contract"))
    const { currentListingProblem } = await load("lib/property-alerts/alert-matcher.ts")
    check("an active-under-contract listing raises no buyer alert; an active one does", !!currentListingProblem({ listing_status: "Active Under Contract" }) && currentListingProblem({ listing_status: "Active" }) === null)
  })
}

async function section13() {
  const rec = { spouse_joinder: { fact: "married", spouse_name: "Marco Ferry", spouse_email: "marco@example.com" } }
  const seller = { name: "Rosalind Ferry", email: "rosalind@example.com", role: "seller" }
  const sendWith = async (spouse: Row | null) => {
    await packetWorld()
    Object.assign(F.db.tables.listings[0], { state: "FL", metadata: rec })
    workingProvider()
    const { dispatchEsignPacket } = await load("lib/esign/dispatch-packet.ts")
    const r = await quiet<any>(() => dispatchEsignPacket(F.db, { brokerageId: B, userId: AU, teamId: null, transactionType: "purchase", listingId: L, propertyAddress: "14 Cedar Run", signers: [seller, ...(spouse ? [spouse] : [])] as never, documents: [] }))
    F.esignChoice = null
    return { ok: r.ok === true, sends: F.sends as number, error: String(r.error ?? "") }
  }
  await sec("13a only the recorded spouse clears the hold", async () => {
    const right = await sendWith({ name: "Marco Ferry", email: "Marco@example.com", role: "spouse" })
    check("[control] the recorded spouse clears it", right.ok && right.sends === 1, right)
    const stranger = await sendWith({ name: "Somebody Else", email: "z@evil.example", role: "spouse" })
    check("a stranger labelled spouse stays held, the mismatch named", !stranger.ok && stranger.sends === 0 && /Somebody Else .*is not the spouse recorded on this listing, Marco Ferry/.test(stranger.error), stranger)
    const renamed = await sendWith({ name: "Dana Whitlock", email: "marco@example.com", role: "spouse" })
    check("the right email with a different name is held for staff review", !renamed.ok && renamed.sends === 0 && /staff review.*Dana Whitlock.*Marco Ferry/.test(renamed.error), renamed)
  })
  await sec("13b every send asks the same reach rule", async () => {
    const attempt = async (mutate: () => void) => {
      await chainWorld({ buyer_commission_acknowledged_at: "2027-03-01T00:00:00Z" })
      workingProvider(); mutate()
      const { submitForSignature } = await load("app/actions/buyer-offer/submit-for-signature.ts")
      const r = await quiet<any>(() => submitForSignature({ offerId: C2, signers: [{ name: "Aisha Morgan", email: "aisha@example.com", role: "buyer" }] }))
      const sends = F.sends as number
      F.esignChoice = null
      return { r, sends }
    }
    const own = await attempt(() => {})
    check("[control] the offer's own agent sends the buyer packet", own.r.success === true && own.sends === 1, own)
    const outside = await attempt(() => { F.seat = OTHER })
    check("an agent outside the team is refused", outside.r.blockerType === "out_of_reach" && outside.sends === 0, outside)
    const revoked = await attempt(() => { F.db.tables.users.find((x: Row) => x.id === AU)!.status = "suspended" })
    check("a revoked seat is refused", revoked.r.success === false && revoked.sends === 0, revoked)
    const vendor = await attempt(() => { F.db.tables.users.find((x: Row) => x.id === AU)!.user_type = "vendor" })
    check("a vendor seat is refused", vendor.r.success === false && vendor.sends === 0, vendor)
  })
  await sec("13c a finished envelope is a held state, never a crash", async () => {
    for (const mode of ["returns", "throws"]) {
      await packetWorld()
      workingProvider()
      const refusal = "DocuSign addRecipients 400: ENVELOPE_INVALID_STATUS The envelope is not in a state that permits this"
      F.esignChoice.resolved.provider.sendForSignature = async () => { if (mode === "throws") throw new Error(refusal); return { success: false, error: refusal } }
      const { dispatchEsignPacket } = await load("lib/esign/dispatch-packet.ts")
      let r: any, thrown = ""
      try { r = await quiet<any>(() => dispatchEsignPacket(F.db, { brokerageId: B, userId: AU, teamId: null, transactionType: "purchase", propertyAddress: "14 Cedar Run", existingEnvelopeId: "ENV-DONE", signers: [{ name: "Aisha Morgan", email: "aisha@example.com", role: "buyer" }], documents: [] })) } catch (e) { thrown = String(e) }
      check(`ENVELOPE_INVALID_STATUS that ${mode} is held with the way forward`, !thrown && r?.ok === false && r.envelopeClosed === true && /new counter/.test(r.error), { r, thrown })
      F.esignChoice = null
    }
    check("the DocuSign adapter passes the error code through", /errorCodeOf\(recipientsRes\)/.test(code("lib/integrations/providers/docusign-provider.ts")))
  })
}

/** The element tree as markup (react-dom/server is refused under the react-server condition these actions need). */
function markup(node: any): string {
  if (node === null || node === undefined || typeof node === "boolean") return ""
  if (Array.isArray(node)) return node.map(markup).join("")
  if (typeof node !== "object") return String(node)
  const { type, props } = node
  if (typeof type === "function") return markup(type(props))
  if (typeof type !== "string") return markup(props?.children)
  const attrs = Object.entries(props ?? {}).filter(([k, v]) => k !== "children" && (typeof v === "string" || typeof v === "number")).map(([k, v]) => ` ${k}="${v}"`).join("")
  return `<${type}${attrs}>${markup(props?.children)}</${type}>`
}

async function main() {
  await section7()
  await section8()
  await section9()
  await section10()
  await section11()
  await section12()
  await section13()

  await sec("6  the signed deal's board: contingencies, next action by party, money, signature state (SIMULATED database, real render)", async () => {
    await packetWorld()
    const day = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10)
    F.db.tables.transactions = [{ id: u(860), brokerage_id: B, property_address: "9 Gull Way", status: "under_contract", purchase_price: 402000, financing_type: "conventional", inspection_period_days: 10, inspection_deadline: day(2), inspection_contingency_removed_at: null, financing_contingency_days: 30, financing_deadline: day(20), financing_contingency_removed_at: null, close_date: day(40), offer_id: null }]
    F.db.tables.transaction_deadlines = [{ id: u(861), brokerage_id: B, transaction_id: u(860), deadline_type: "contingency_hoa_review", deadline_date: day(-1), completed_at: null, status: "pending", source_document_id: null }]
    F.db.tables.transaction_title_escrow = [{ brokerage_id: B, transaction_id: u(860), earnest_money_amount: 10000, earnest_money_held_by: "Bayside Title", earnest_money_received_date: day(-3) }]
    F.db.tables.transaction_lenders = []
    F.db.tables.documents = [{ id: u(862), brokerage_id: B, transaction_id: u(860), classification: "addendum", signature_completeness: { signatures: [{ signer_role: "buyer", signer_name: "Aisha Morgan", signed: true }, { signer_role: "seller", signer_name: "Devon Kirk", signed: false }] }, created_at: day(-2) }]
    ;(globalThis as any).React = await import("react")
    const { DealBoard } = await load("app/dashboard/transactions/[id]/deal-board.tsx")
    const html = async (tenant: string) => markup(await DealBoard({ transactionId: u(860), brokerageId: tenant }))
    const board = await html(B)
    check("every open contingency shows its deadline, owner, status and evidence", /data-contingency="inspection"/.test(board) && /data-contingency="financing"/.test(board) && /data-contingency="hoa_review"/.test(board) && /Buyer and buyer's agent/.test(board) && /Overdue/.test(board) && /No evidence on file/.test(board))
    check("each party has a next action", ["You", "Buyer", "Seller", "Lender", "Title"].every((w) => board.includes(`>${w}</dt>`)))
    check("the money timeline shows earnest money held, appraisal, financing and closing", /Held by Bayside Title, received/.test(board) && /Appraisal/.test(board) && /Financing/.test(board) && /Closing/.test(board))
    check("a document names who still has to sign", /Waiting for Devon Kirk/.test(board))
    check("a signed deal's board offers no showing and no new contract", !/<button|showing|Make an offer|Record counter|Submit to compliance/i.test(board))
    check("[adverse] another tenant reads none of the deal", !/9 Gull Way|402,000/.test(await html(u(999))))
    check("the board leads the deal page and the working sections fold under it", /signedDeal && <DealBoard/.test(code("app/dashboard/transactions/[id]/page.tsx")) && /<DealTools folded=\{signedDeal\}>/.test(code("app/dashboard/transactions/[id]/page.tsx")))
    const { CounterOfferHistory } = await load("app/components/features/offers/counteroffer-history.tsx")
    const history = markup(CounterOfferHistory({ currentOfferId: "b", history: [{ id: "a", current_round: 1, offer_price: 400000, status: "countered", buyer_signed_at: "2027-03-01", created_at: "2027-03-01", metadata: {} }, { id: "b", current_round: 2, offer_price: 402000, status: "submitted", seller_signed_at: "2027-03-02", created_at: "2027-03-02", metadata: { seller_counter_signer: { names: ["Devon Kirk"] } } }] as never }))
    check("the counter timeline names who countered what, who signed and when, and who has not", /Counter 1 from seller/.test(history) && /\$402,000/.test(history) && /seller Devon Kirk Mar/.test(history) && /Still to sign: buyer/.test(history), history.slice(0, 400))
  })

  await sec("1d  recovered must-passes: right signers at send, no signing after the deadline, sold homes, non-standard dates, phone booking", async () => {
    const files = await packetWorld()
    const S = await load("scripts/wave160-pilot-a-packet.ts")
    const { dispatchEsignPacket } = await load("lib/esign/dispatch-packet.ts")
    const two = await fillAndReadBack(files, "offer-two-buyers", await S.sampleForm("Offer (sample)", [S.OFFER_FIELDS[0], { ...S.OFFER_FIELDS[0], name: "Buyer 2 Name" }]), { propertyAddress: "88 Saltmeadow Lane", parties: { mode: "offer", buyers: ["Aisha Morgan", "Sam Morgan"], sellers: ["Devon Kirk"], agentName: "Jordan Reyes" }, fieldValues: {} })
    const send = (names: string[]) => quiet<any>(() => dispatchEsignPacket(F.db, { brokerageId: B, userId: AU, teamId: null, transactionType: "purchase", propertyAddress: "88 Saltmeadow Lane", signers: names.map((name) => ({ name, email: `${name.split(" ")[0].toLowerCase()}@example.com`, role: "buyer" })), documents: [{ name: "Offer", storagePath: two.filledPath! }] }))
    F.esignAsked = 0
    const short = await send(["Aisha Morgan"])
    check("a buyer the form names who is not a signer holds the send, named", short.ok === false && /Sam Morgan/.test(short.error ?? "") && F.esignAsked === 0, { short, fields: two.fields })
    await send(["Aisha Morgan", "Sam Morgan"])
    check("[control] with both named buyers as signers it goes on to the provider", F.esignAsked === 1, F.esignAsked)

    const late = async (deadline: string | null) => {
      await chainWorld({ status: "submitted", buyer_signed_at: null, fully_signed_contract_received_at: null, compliance_passed_at: null, seller_response_type: null, esign_status: "sent", provider_envelope_id: "env-late", response_deadline: deadline })
      const { finalizeVoiceCockpitPacket } = await load("lib/esign-webhooks/finalize-packet.ts")
      await quiet<any>(() => finalizeVoiceCockpitPacket(F.db, "env-late", "docusign"))
      return F.db.tables.offers.find((o: Row) => o.id === C2)!
    }
    const after = await late("2026-01-01T00:00:00Z")
    check("a signature that completes after the response deadline forms no contract and tells a person", after.status !== "accepted" && !after.fully_signed_contract_received_at && (F.db.tables.activities ?? []).some((a: Row) => a.activity_type === "offer.signature.after_deadline"), after)
    const intime = await late("2099-01-01T00:00:00Z")
    check("[control] inside the deadline the same completion accepts the counter", intime.status === "accepted" && !!intime.fully_signed_contract_received_at, intime)
    check("sending for signature refuses a passed response deadline (wired)", /responseDeadlinePassed\(/.test(code("app/actions/buyer-offer/submit-for-signature.ts")))
    check("the other completion path holds a late signature too (wired)", /heldLateSignature\(/.test(code("lib/forms/esign-execution-loop.ts")))

    const C = await load("lib/transactions/contingency-deadlines.ts")
    const yes = (status: string) => ({ status, metadata: { backup_offers: { accepting: true } } })
    check("a sold or withdrawn home invites no backup, whatever the seller said earlier", ["sold", "withdrawn", "cancelled", "expired", "active"].every((s) => !C.invitesBackupOffers(yes(s), "Active Under Contract")))

    await chainWorld()
    const sent = () => F.db.tables.notifications.map((n: Row) => String(n.type))
    F.db.tables.transactions.push({ id: u(830), brokerage_id: B, agent_id: AG, property_address: "9 Gull Way", status: "under_contract", deleted_at: null })
    F.db.tables.users.push({ id: u(832), brokerage_id: B, user_type: "broker_owner", status: "active", deleted_at: null, team_id: null })
    F.db.tables.transaction_deadlines = [{ id: u(831), brokerage_id: B, transaction_id: u(830), deadline_type: "contingency_hoa_review", deadline_date: "2027-03-01", extension_date: null, completed_at: null, status: "pending" }]
    const W = await load("lib/kernel/calendar-deadline-watcher.ts")
    await quiet<any>(() => W.runDealDeadlineLoops(F.db, new Date("2027-03-03T12:00:00Z")))
    check("a passed non-standard contingency (HOA review) tells the agent and escalates like a standard one", sent().some((t: string) => t.startsWith("contingency_hoa_review_passed")) && sent().some((t: string) => t.startsWith("contingency_hoa_review_escalated")), sent())

    const V = await load("lib/voice/twilio-voice.ts")
    const book = async (listing: Row) => {
      await chainWorld()
      F.db.tables.listings = [{ id: u(840), brokerage_id: B, address: "9 Gull Way", deleted_at: null, metadata: {}, ...listing }]
      F.db.tables.showings = []
      const out = await quiet<any>(() => V.bookShowingFromCall(F.db, { brokerageId: B, agentUserId: AU, identity: { agentName: "Jordan" } } as never, { id: u(841), contact_id: BUYER, agent_id: AG }, "2027-03-05T15:00:00Z", { checkWindow: async () => ({ confirm: true, reason: "calendar_open", agentUserId: null }), text: async () => {} } as never, "9 Gull Way"))
      return { out, rows: F.db.tables.showings as Row[] }
    }
    const open = await book({ status: "active" })
    check("a phone booking carries the listing id", open.rows.length === 1 && open.rows[0].listing_id === u(840), open)
    const held = await book({ status: "pending" })
    check("[adverse] a home under contract is not booked from a call", held.rows.length === 0 && held.out.booked === "failed", held)
  })

  await sec("1c  the countered chain and the transaction gate (SIMULATED)", async () => { await section3() })

  await sec("1b  e-sign without a key: envelope shape, Connect HMAC, duplicate, pinned SHA (CONTRACT TEST, SIMULATED provider)", async () => { await section2() })

  await sec("1  three real filled PDFs, read back; a blank required field is flagged and never sent (SIMULATED database, real PDF bytes)", async () => { await section1() })

  await sec("2e  deal deadline loops: contingency, counter, backup (SIMULATED clock)", async () => {
    await world()
    const loops = await load("lib/kernel/calendar-deadline-watcher.ts")
    const expiry = await load("lib/buyer-offer/expire-offers.ts")
    const BROKER = u(800), LEAD = u(801), TEAM = u(802), BUY = u(803), T = u(810), RO = u(820), CO = u(821), BK = u(822)
    const t0 = Date.parse("2027-03-01T12:00:00Z"), at = (h: number) => new Date(t0 + h * 3_600_000)
    const db = () => F.db
    db().tables.users.push({ id: BROKER, brokerage_id: B, team_id: null, user_type: "broker_owner" }, { id: LEAD, brokerage_id: B, team_id: TEAM, user_type: "team_lead" })
    db().tables.users.find((x: Row) => x.id === AU).team_id = TEAM
    db().tables.teams = [{ id: TEAM, brokerage_id: B, team_lead_id: LEAD }]
    db().tables.notifications = []
    const bells = (prefix: string) => db().tables.notifications.filter((n: Row) => String(n.type).startsWith(prefix))
    const who = (prefix: string) => bells(prefix).map((n: Row) => n.user_id ?? n.contact_id).sort()
    const tick = (h: number, client: any = db()) => quiet<any>(() => loops.runDealDeadlineLoops(client, at(h)))

    // 1 · contingency: passed → agent; still open 24h later → team lead; once each
    db().tables.transactions.push({ id: T, brokerage_id: B, agent_id: AG, listing_id: L, offer_id: null, status: "under_contract", stage: "UNDER_CONTRACT", property_address: ADDRESS.street, inspection_deadline: "2027-03-01T10:00:00Z", deleted_at: null })
    await tick(-3)
    check("[control] before the deadline nothing is sent", bells("contingency_").length === 0, bells("contingency_"))
    await tick(0); await tick(0)
    check("a passed contingency deadline tells the agent once (two ticks)", who("contingency_inspection_passed").join() === AU && bells("contingency_").length === 1, bells("contingency_"))
    await tick(25); await tick(26)
    check("still open 24h later: the team lead is told once, past the agent", who("contingency_inspection_escalated").join() === LEAD && bells("contingency_").length === 2, bells("contingency_"))
    check("each step is ledgered", F.ev.filter((e: string) => e.startsWith("ledger:deal.deadline.contingency")).length === 2, F.ev)
    db().tables.notifications = []; db().tables.transactions[0].inspection_contingency_removed_at = "2027-03-01T09:00:00Z"
    await tick(48)
    check("[adverse] a deadline already met: nothing", bells("contingency_").length === 0, bells("contingency_"))
    db().tables.transactions[0].inspection_contingency_removed_at = null
    const blind = { from: (t: string) => (t === "transactions" ? { select: () => ({ eq: () => ({ eq: () => Promise.resolve({ data: null, error: { message: "permission denied" } }) }) }) } : db().from(t)) }
    const unread = await tick(1, blind)
    check("[adverse] unreadable deadlines: 'could not check' to the brokers, never clear", unread.couldNotCheck.some((x: string) => /contingency/.test(x)) && who("deadlines_unchecked_contingency").includes(BROKER) && bells("contingency_").length === 0, { unread, n: db().tables.notifications })
    db().tables.transactions[0].inspection_deadline = "next Friday"
    const garbled = await tick(1)
    check("[adverse] an unreadable deadline value is could-not-check, not 'not due'", garbled.couldNotCheck.some((x: string) => /unreadable/.test(x)), garbled)
    const scan = await load("lib/workflow/intelligence/proactive-checks.ts")
    const keep = F.db; F.db = { from: () => ({ select: () => ({ in: () => ({ eq: () => Promise.resolve({ data: null, error: { message: "permission denied" } }) }) }) }) }
    const refused = await quiet<any>(() => scan.scanContingenciesNearingDeadline({ brokerageId: B }).then(() => "answered", () => "refused"))
    F.db = keep
    check("the daily contingency scan refuses on a read error", refused === "refused", refused)

    // 2 · counter: reminders to the side that must answer, then both sides on expiry
    db().tables.transactions.length = 0; db().tables.notifications = []
    Object.assign(db().tables.listings[0], { agent_id: u(15), seller_contact_id: SELLER, status: "active", metadata: {} })
    const base = db().tables.offers[0]
    Object.assign(base, { id: RO, listing_id: L, status: "countered" })
    db().tables.offers.push({ ...base, id: CO, parent_offer_id: RO, offer_type: "counter", status: "submitted", seller_signed_at: "2027-02-28T00:00:00Z", buyer_signed_at: null, response_deadline: at(20).toISOString(), metadata: {} })
    await tick(0); await tick(0)
    check("24h ahead: the BUYER side (the seller countered) is reminded once", who("offer_deadline_24h").join() === [AU, BUYER].sort().join(), bells("offer_deadline_"))
    await tick(18.5); await tick(19)
    check("2h ahead: one more, once", who("offer_deadline_2h").join() === [AU, BUYER].sort().join() && bells("offer_deadline_").length === 4, bells("offer_deadline_"))
    db().tables.activities.push({ id: u(830), brokerage_id: B, entity_type: "offer", entity_id: CO, activity_type: "buyer.offer.submitted", status: "completed", created_at: "2027-02-28T00:00:00Z" })
    const sweep = await quiet<any>(() => expiry.sweepDueOfferExpirations({ from: (t: string) => db().from(t) } as never, { now: at(21) }))
    await quiet(() => loops.tellBothSidesExpired(db(), B, CO))
    check("expiry tells both agents and both people they represent, once", sweep.expired === 1 && who("offer_expired").join() === [AU, OTHER, BUYER, SELLER].sort().join(), { sweep, w: who("offer_expired") })

    // 3 · backup: the first contract ends
    db().tables.notifications = []
    db().tables.transactions.push({ id: T, brokerage_id: B, agent_id: AG, listing_id: L, offer_id: CO, status: "lost", stage: "LOST", deleted_at: null })
    db().tables.offers.push({ ...base, id: BK, parent_offer_id: null, offer_type: "backup", status: "accepted", transaction_id: null, response_deadline: null, metadata: { backup: { position: 2 } } })
    const propose = (h: number) => quiet<any>(() => loops.proposeBackupPromotion(db(), B, L, at(h)))
    check("[adverse] no seller opt-in: no proposal", (await propose(0)) === "none" && bells("backup_").length === 0)
    db().tables.listings[0].metadata = { backup_offers: { accepting: true } }
    db().tables.transactions[0].status = "under_contract"; db().tables.transactions[0].stage = "UNDER_CONTRACT"
    check("[control] while the first contract stands: no proposal", (await propose(0)) === "none")
    db().tables.transactions[0].status = "lost"; db().tables.transactions[0].stage = "LOST"
    const ran = await tick(0); const again = await propose(1)
    check("the tick proposes to the LISTING agent once, with a manager signal; nothing is promoted", ran.backup === 1 && again === "waiting" && who("backup_promotion_proposed").join() === OTHER && F.ev.filter((e: string) => e === "publishManagerSignal").length === 1 && db().tables.transactions.length === 1, { ran, again, w: who("backup_promotion_proposed"), ev: F.ev })
    const up = await propose(73), still = await propose(74), gone = await propose(146), after = await propose(300)
    check("unanswered: escalates once at 72h, expires once at 144h, then stays closed", up === "escalated" && still === "waiting" && gone === "expired" && after === "none" && who("backup_promotion_escalated").join() === BROKER, { up, still, gone, after, w: who("backup_promotion_escalated") })
    check("the stage change also proposes (event reactor wire)", /TRANSACTION_STAGE_CHANGED && params\.entityType === "transaction"[\s\S]{0,600}proposeBackupPromotion\(/.test(code("lib/kernel/event-reactor.ts")))
    check("the hourly cron runs the loops", /runDealDeadlineLoops\(/.test(code("app/api/cron/deadline-watcher/route.ts")))

    // 4 · AI OFF (the platform switch): the loop still observes and notifies, and executes nothing
    const controls = await load("lib/platform/platform-controls.ts")
    db().tables.platform_settings = [{ id: u(840), ai_enabled: false, emergency_mode: false }]
    db().tables.notifications = []; db().tables.offers.find((o: Row) => o.id === BK).metadata = { backup: { position: 2 } }
    Object.assign(db().tables.transactions[0], { status: "lost", stage: "LOST" })
    db().tables.transactions.push({ ...db().tables.transactions[0], id: u(841), listing_id: null, status: "under_contract", stage: "UNDER_CONTRACT", inspection_deadline: "2027-03-01T10:00:00Z", inspection_contingency_removed_at: null })
    const state = () => JSON.stringify([db().tables.transactions, db().tables.listings, db().tables.offers.map((o: Row) => [o.id, o.status, o.transaction_id, o.offer_price])])
    const before = state()
    const dark = await tick(1)
    check("[control] the switch really is off", controls.resolvePlatformHalt((await controls.getPlatformControls(db() as never)) as never).halted === true)
    check("AI off: a passed contingency and a ready backup are still observed and told", dark.contingency > 0 && dark.backup === 1 && who("contingency_inspection_passed").join() === AU && who("backup_promotion_proposed").join() === OTHER, { dark, n: db().tables.notifications })
    check("AI off: nothing executed (no deal, listing or offer changed)", state() === before, { before, after: state() })
    check("the loop asks no model (no AI import)", !/from ["']@\/lib\/ai\/|import\(["']@\/lib\/ai\/|generateText/.test(code("lib/kernel/calendar-deadline-watcher.ts")))
  })
  await sec("2d  backups: the seller's yes, one standing contract per listing, the deadline", async () => {
    await world()
    const C = await load("lib/transactions/contingency-deadlines.ts")
    const G1 = await load("lib/transactions/transaction-creation-gate.ts")
    const bridge = await load("lib/transactions/offer-bridge.ts")
    const states = await load("lib/esign/packet-states.ts")
    const yes = { status: "pending", metadata: { backup_offers: { accepting: true } } }
    check("backups invited only on the seller's recorded yes while Active Under Contract", C.invitesBackupOffers(yes, "Active Under Contract") === true && !C.invitesBackupOffers({ status: "pending", metadata: {} }, "Active Under Contract") && !C.invitesBackupOffers(yes, "Pending") && !C.invitesBackupOffers(yes, "Under Contract"))
    F.db.tables.transactions.push({ id: u(810), brokerage_id: B, listing_id: L, offer_id: u(900), status: "under_contract", deleted_at: null })
    F.db.tables.offers.push({ id: u(900), brokerage_id: B, listing_id: L, metadata: {} }, { id: u(901), brokerage_id: B, listing_id: L, metadata: {} })
    const standing = await G1.standingDealsOnListing(F.db, { brokerageId: B, listingId: L, offerId: u(901) })
    check("a second offer sees the standing contract", standing.ok && standing.dealIds.length === 1, standing)
    check("[control] the deal's own offer does not stand in its own way", (await G1.standingDealsOnListing(F.db, { brokerageId: B, listingId: L, offerId: u(900) })).dealIds.length === 0)
    const held = await bridge.recordBackupPosition(F.db, { brokerageId: B, offerId: u(901), listingId: L })
    check("the second offer is held at position 2, kept on a second call, and no deal is made", held.position === 2 && (await bridge.recordBackupPosition(F.db, { brokerageId: B, offerId: u(901), listingId: L })).position === 2 && F.db.tables.transactions.length === 1, held)
    check("[adverse] another tenant cannot take a position", (await bridge.recordBackupPosition(F.db, { brokerageId: u(999), offerId: u(901), listingId: L })).ok === false)
    check("a signed contract with a missing signature is held whatever the side's checklist lists", G1.findUnexecutedContractInstruments([{ id: "d1", classification: "signed_contract", extracted_fields: null, ai_extraction_status: null }], { sequence: ["a"], addendumDocumentIds: [] }).length === 1)
    check("a passed response deadline is passed; none is open; garbage is passed", states.responseDeadlinePassed("2026-01-01T00:00:00Z") && !states.responseDeadlinePassed(null) && states.responseDeadlinePassed("next week"))
    check("accept is refused past the deadline (wired)", /responseDeadlinePassed\(/.test(code("app/actions/buyer-offer/respond-to-counter.ts")))
    check("promotion needs the seller's recorded yes and is a person's act", /sellerAgreed !== true/.test(code("app/actions/buyer-offer/submit-to-compliance.ts")))
    check("an agent's note never stands in for the seller: promotion needs the seller's own signature on the backup contract", /if \(!isOfferFullyExecuted\(offer as never\)\) return/.test(code("app/actions/buyer-offer/submit-to-compliance.ts")))
    const bar = code("app/crm/contacts/[contactId]/offers/[offerId]/offer-actions-bar.tsx")
    check("on screen the agent's yes is labelled an attestation, not the seller's signature", /I attest the seller agreed/.test(bar) && /agent attestation/.test(bar) && /The seller has not signed it/.test(bar))
  })

  await sec("5  a signed deal offers no contract action, only its next step", async () => {
    const actions = code("app/components/offer/offer-agent-actions.tsx")
    const gated = (label: string) => new RegExp(`\\{!signed && \\(<>(?:(?!</>)[\\s\\S])*?${label}`).test(actions)
    check("submit, accept, counter and packet scan are absent once signed", ["Submit to compliance", "Record seller accepted", "Record counter", "Run packet scan"].every(gated))
    check("a held backup is signed too: the same actions are gone", /const signed\s*=\s*!!state\.transaction_id \|\| !!state\.held_backup/.test(actions))
    const { offerRowToActionsState } = await load("lib/transactions/transaction-creation-gate.ts") // FIXTURE MOVED: the function lives there now
    check("[control] a backup row reads held; an ordinary offer does not", offerRowToActionsState({ metadata: { backup: { position: 2 } } }).held_backup === true && offerRowToActionsState({ metadata: {} }).held_backup === false)
    check("[control] upload and flag stay", !gated("Upload document") && !gated("Flag issue") && /Upload document/.test(actions))
    check("the offer page shows the deal's contingencies and dates", /dealContingencyStates\(/.test(code("app/crm/contacts/[contactId]/offers/[offerId]/page.tsx")))
  })

  console.log(`\n${failed === 0 ? "WAVE160_PILOT_A_PASS" : "WAVE160_PILOT_A_FAIL"} — ${passed} passed, ${failed} failed`)
  process.exit(failed === 0 ? 0 : 1)
}
main().catch((e) => { console.error(e); console.log("WAVE160_PILOT_A_FAIL — threw"); process.exit(1) })
