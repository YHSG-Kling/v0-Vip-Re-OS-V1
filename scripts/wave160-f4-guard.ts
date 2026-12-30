/**
 * scripts/wave160-f4-guard.ts — WAVE 160, lane F4 (signed documents, Pilot A).
 *
 *   A  DocuSign adapter: completion is the ENVELOPE status; the combined PDF and the Certificate of Completion are downloaded at the
 *      full account API path with the bearer token. Fixtures are the documented shapes (Envelopes:get, EnvelopeDocuments:list —
 *      developers.docusign.com/docs/esign-rest-api/reference/envelopes/…, read 2026-12-28): no status / signed field on a document,
 *      `uri` relative.
 *   B  Retention: both files are kept once on the documents path; an out-of-order or duplicate completion callback adds nothing.
 *   C  The webhook: one signer finishing is not completion; a completed envelope is retained.
 *   D  Counter acceptance is refused until a counter carrying the buyer's signature is on the offer.
 *   E  CDA to title: no placeholder sender; a secure link to the CDA itself, openable through the real document door.
 *
 * Run:  NODE_OPTIONS=--max-old-space-size=6144 npx tsx scripts/wave160-f4-guard.ts
 * Each item has a positive case, the adverse case and a NEGATIVE CONTROL (the defect re-introduced in a temporary copy of the
 * source, removed in `finally`). Evidence label: SIMULATED — the connector gateway, storage and database are in-memory; no
 * provider was called and no PDF was rendered (the fixture bytes are a stub with a %PDF- header).
 * BLIND SPOTS: sendCdaToTitleAction itself is read from source here (scripts/wave159-a2-guard.ts drives it); the webhook route is
 * read from source; DocuSign's real bytes, Connect delivery and combined-PDF byte stability need a developer-sandbox run.
 */
import { registerHooks } from "node:module"
import { readFileSync, writeFileSync, unlinkSync, existsSync } from "node:fs"
import { pathToFileURL } from "node:url"
import { join } from "node:path"
import { stripComments } from "./strip-comments"
import { memSupabase } from "./in-memory-supabase"

const ROOT = process.cwd()
let passed = 0, failed = 0
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; console.log(`  ✓ ${name}`) }
  else { failed++; console.log(`  ✗ ${name}${detail === undefined ? "" : ` — ${JSON.stringify(detail)?.slice(0, 500)}`}`) }
}
const section = (s: string) => console.log(`\n═══ ${s} ═══`)
const code = (f: string) => (existsSync(join(ROOT, f)) ? stripComments(readFileSync(join(ROOT, f), "utf8")) : "")

const G = globalThis as any
G.__F4 = { db: null, calls: [] as any[], envelopeStatus: "sent", certificateBody: "%PDF-1.7 certificate", seat: "u0000000-0000-4000-8000-000000000001" }
const data = (c: string) => `data:text/javascript,${encodeURIComponent(c)}`
const STUBS: Record<string, string> = {
  "server-only": "export {}",
  "@/lib/documents/deal-document-store": "export const storeDealDocument = async () => { globalThis.__F4.stored++; return { ok: true, documentId: 'd' } }",
  "@/lib/supabase/service": "export const createServiceClient = () => globalThis.__F4.db",
  "@/lib/supabase/server": "export const createClient = async () => Object.assign(globalThis.__F4.db, { auth: { getUser: async () => ({ data: { user: { id: globalThis.__F4.seat } } }) } })",
  "@/lib/documents/scan-uploaded-document": "export const scanUploadedDocument = async () => {}",
  "@/lib/kernel/agent-identity": "export const resolveAgentId = async () => null; export const resolveAgentIdInBrokerage = async () => null",
  "@/lib/buyer-offer/compliance-gate": "export const checkCompliancePassed = async () => ({ passed: true })",
  "@/lib/buyer-offer/status-sync": "export const syncOfferStatus = async () => ({ success: true, newStatus: 'accepted' })",
  "@/lib/kernel/action-ledger": "export const ledgerSessionAction = async (_c, fn) => fn()",
  "@/lib/commission/agent-concession": "export const unauthorizedConcessionsOnOfferChain = async () => ({ ok: true, unauthorized: [] }); export const unauthorizedConcessionRefusal = () => ''",
  // The DocuSign REST surface, answering in the documented shapes. Anything off the account API path, or without the bearer, 401s.
  "@/lib/agentic-os/connector-gateway": `export const callConnector = async (r) => {
    const F = globalThis.__F4; F.calls.push(r)
    const base = 'restapi/v2.1/accounts/ACC/envelopes/ENV1'
    const res = (d) => ({ ok: true, status: 200, data: d, error: null })
    if (r.auth?.style !== 'bearer' || r.auth.token !== 'TOKEN' || !String(r.path).startsWith(base)) return { ok: false, status: 401, data: null, error: 'unauthorized' }
    const sub = r.path.slice(base.length)
    if (sub === '') return res({ envelopeId: 'ENV1', status: F.envelopeStatus, statusChangedDateTime: '2016-10-05T01:04:58.7770000Z', documentsCombinedUri: '/envelopes/ENV1/documents/combined', certificateUri: '/envelopes/ENV1/documents/certificate', ...(F.envelopeStatus === 'completed' ? { completedDateTime: '2016-10-05T02:00:00.0000000Z' } : {}) })
    if (sub === '/documents') return res({ envelopeId: 'ENV1', envelopeDocuments: [
      { availableDocumentTypes: [{ isDefault: 'true', type: 'electronic' }], display: 'inline', documentId: '1', includeInDownload: 'true', name: 'Offer.pdf', order: '1', signerMustAcknowledge: 'no_interaction', type: 'content', uri: '/envelopes/ENV1/documents/1' },
      { availableDocumentTypes: [{ isDefault: 'true', type: 'electronic' }], display: 'inline', documentId: 'certificate', includeInDownload: 'true', name: 'Summary', order: '999', signerMustAcknowledge: 'no_interaction', type: 'summary', uri: '/envelopes/ENV1/documents/certificate' }] })
    if (r.responseType === 'arraybuffer' && sub === '/documents/combined') return res(Buffer.from('%PDF-1.7 combined'))
    if (r.responseType === 'arraybuffer' && sub === '/documents/certificate') return res(Buffer.from(F.certificateBody))
    return { ok: false, status: 404, data: null, error: 'not found' } }`,
}
registerHooks({
  resolve(spec: string, ctx: any, next: any) {
    if (STUBS[spec] !== undefined) return { url: data(STUBS[spec]), shortCircuit: true }
    return next(spec, ctx)
  },
})

/** NEGATIVE CONTROL: import a copy of `file` with one defect written back in. The copy is removed in `finally`. */
let ctl = 0
async function mutated(file: string, from: string | RegExp, to: string): Promise<any> {
  const src = readFileSync(join(ROOT, file), "utf8")
  const out = src.replace(from, to)
  if (out === src) throw new Error(`control could not re-introduce the defect in ${file}`)
  const copy = join(ROOT, file.replace(/(\.ts)$/, `.f4ctl${++ctl}$1`))
  writeFileSync(copy, out)
  try { return await import(pathToFileURL(copy).href) } finally { unlinkSync(copy) }
}
const load = async (f: string): Promise<any> => { try { return await import(pathToFileURL(join(ROOT, f)).href) } catch (e) { check(`module loads: ${f}`, false, String((e as Error).message)); return {} } }

const B = "11111111-1111-4111-8111-111111111111"
const world = () => {
  const db: any = memSupabase({
    offers: [{ id: "22222222-2222-4222-8222-222222222222", brokerage_id: B, provider_envelope_id: "ENV1", contact_id: "33333333-3333-4333-8333-333333333333", agent_id: null, transaction_id: null }],
    listing_agreements: [], documents: [], signature_requests: [], activities: [], self_heal_events: [],
  }, { unique: { documents: [["id"]] }, uuidIds: true })
  db.objects = new Map<string, Uint8Array>()
  // FIXTURE MOVED (wave 160, pilot A): retention reads the kept copy back to check its pinned SHA-256, so the fake bucket can be read.
  db.storage = { from: () => ({ upload: async (p: string, b: Uint8Array) => { db.objects.set(p, b); return { data: { path: p }, error: null } }, download: async (p: string) => (db.objects.has(p) ? { data: new Blob([db.objects.get(p) as BlobPart]), error: null } : { data: null, error: { message: "not found" } }), createSignedUrl: async (p: string) => ({ data: { signedUrl: `https://signed.example/${p}` }, error: null }) }) }
  G.__F4.db = db
  return db
}

/** A section that throws (the capability is absent) is a FAILED check, and the later sections still run. */
async function sec(name: string, fn: () => Promise<void>) {
  section(name)
  try { await fn() } catch (e) { check(`${name}: ran to the end`, false, String((e as Error)?.message ?? e)) }
}

async function main() {
  const { DocusignProvider } = await load("lib/integrations/providers/docusign-provider.ts")
  const make = (P: any) => new P({ apiKey: "TOKEN", profileId: "ACC", baseUri: "https://demo.docusign.net" })
  const sync = (p: any) => p.syncDocuments({ externalTransactionId: "ENV1", contactId: "c" })

  await sec("A  DocuSign: completion from the envelope; authenticated full-path downloads", async () => {
    G.__F4.envelopeStatus = "sent"
    const open = await sync(make(DocusignProvider))
    check("[adverse] envelope 'sent' → nothing signed, nothing downloadable", open.success && open.documents.every((d: any) => !d.isSigned && !d.download))
    G.__F4.envelopeStatus = "completed"; G.__F4.calls.length = 0
    const done = await sync(make(DocusignProvider))
    const combined = done.documents?.find((d: any) => d.externalDocumentId === "combined")
    const cert = done.documents?.find((d: any) => d.externalDocumentId === "certificate")
    check("envelope 'completed' → signed combined PDF and Certificate of Completion, plus the listed document marked signed", !!combined?.isSigned && !!cert?.isSigned && done.documents.some((d: any) => d.externalDocumentId === "1" && d.isSigned), done.documents)
    check("no document carries the relative, unauthenticated uri as a link", done.documents.every((d: any) => !d.url))
    const pdf = await combined?.download?.(), coc = await cert?.download?.()
    const paths = G.__F4.calls.map((c: any) => c.path)
    check("both download at restapi/v2.1/accounts/{id}/envelopes/{id}/documents/{combined|certificate} with the bearer", !!pdf?.ok && !!coc?.ok && paths.includes("restapi/v2.1/accounts/ACC/envelopes/ENV1/documents/combined") && paths.includes("restapi/v2.1/accounts/ACC/envelopes/ENV1/documents/certificate"), paths)
    const old = await mutated("lib/integrations/providers/docusign-provider.ts", /const completed = String\([^\n]*\n/, "const completed = false // d.status === 'completed' || d.signed === true\n")
    const oldDone = await sync(make(old.DocusignProvider))
    check("[control] reading completion off the document list (old adapter) finds nothing signed on the documented shape", oldDone.documents.every((d: any) => !d.isSigned && !d.download))
  })

  await sec("B  retention: once, through the documents path", async () => {
    const pkg = await load("lib/esign-webhooks/download-signed-package.ts")
    G.__F4.provider = make(DocusignProvider)
    STUBS["@/lib/integrations/resolve-esign-provider"] = "export const resolveESignProviderForActor = async () => ({ provider: globalThis.__F4.provider, providerName: 'docusign' })"
    let db = world()
    const run = (m: any = pkg) => m.retainSignedEnvelope(db, { brokerageId: B, envelopeId: "ENV1", provider: "docusign" })
    G.__F4.envelopeStatus = "sent"
    const early = await run()
    check("[adverse] a callback that arrives before the envelope completes stores nothing", early.success && db.tables.documents.length === 0 && db.objects.size === 0, early)
    G.__F4.envelopeStatus = "completed"
    const first = await run(), second = await run()
    const rows = db.tables.documents
    check("completion keeps the signed PDF and the certificate", first.success && first.documents_stored === 2 && db.objects.size === 2 && rows.some((d: any) => d.document_type === "certificate_of_completion") && rows.some((d: any) => d.document_type === "signed_contract"), { first, rows })
    check("each is a private reference on the offer, never a provider link", rows.every((d: any) => String(d.storage_url).startsWith("docref://documents/") && d.metadata?.linked_offer_id === "22222222-2222-4222-8222-222222222222"), rows)
    check("a duplicate callback adds no row", second.success && second.documents_stored === 0 && rows.length === 2, { second, n: rows.length })
    db = world(); G.__F4.certificateBody = "<html>error</html>"
    const bad = await run()
    check("[adverse] a non-PDF certificate is refused by name (the webhook answers 500, the next delivery retries)", bad.success === false && /certificate/.test(bad.error ?? "") && !db.tables.documents.some((d: any) => d.document_type === "certificate_of_completion"), bad)
    G.__F4.certificateBody = "%PDF-1.7 certificate"
    const unkeyed = await mutated("lib/esign-webhooks/retain-provider-document.ts", "const documentId = providerDocumentId(brokerageId, envelopeId, doc.externalDocumentId)", "const documentId = crypto.randomUUID()")
    db = world()
    const d1 = (await sync(G.__F4.provider)).documents[0]
    for (let i = 0; i < 2; i++) await unkeyed.retainProviderDocument(db, { brokerageId: B, envelopeId: "ENV1", provider: "docusign", doc: d1, documentType: "signed_contract" })
    check("[control] without the derived id a replay files a second copy", db.tables.documents.length === 2)

    db = world(); G.__F4.certificateBody = "<html>error</html>"
    await run(); await run()
    const ex = () => db.tables.self_heal_events
    const open = () => { const last = new Map<string, any>(); for (const r of ex()) last.set(r.subject, r); return [...last.values()].filter((r) => r.outcome === "escalated") }
    check("a retention failure stays open after its delivery: ONE item, on the certificate, not one per redelivery", ex().length === 1 && open().length === 1 && open()[0].brokerage_id === B && open()[0].detail?.external_document_id === "certificate", ex())
    const keep = await load("lib/esign-webhooks/retain-provider-document.ts")
    const d0 = (await sync(G.__F4.provider)).documents.find((d: any) => d.externalDocumentId === "combined")
    await keep.retainProviderDocument(db, { brokerageId: B, envelopeId: "ENV1", provider: "docusign", doc: d0, documentType: "signed_contract" })
    await keep.recordRetentionOutcome(db, { brokerageId: B, envelopeId: "ENV2", externalDocumentId: "certificate", error: null })
    check("[adverse] success for another document or another envelope closes nothing", open().length === 1, ex())
    G.__F4.certificateBody = "%PDF-1.7 certificate"
    await run()
    check("a later success for that same document closes it", open().length === 0 && ex().some((r: any) => r.outcome === "resolved"), ex())

    db = world()
    db.tables.signature_requests.push({ id: "s1", brokerage_id: B, provider_envelope_id: "ENV1", request_status: "sent", request_type: "addendum", evidence: {} })
    db.tables.offers.length = 0
    await keep.recordRetentionOutcome(db, { brokerageId: B, envelopeId: "ENV1", externalDocumentId: "combined", error: "addendum copy not kept" })
    await run()
    check("an addendum's open item survives the rest of the same delivery", open().length === 1, ex())
    const keyedClose = (x: string) => /signedDocumentId = stored\.documentId[\s\S]*?externalDocumentId: "combined", error: null[\s\S]*?const pinned =/.test(x)
    check("[control] the finder sees a missing close", !keyedClose("signedDocumentId = stored.documentId\n const pinned = {}"))
    check("the addendum path (webhook or cron) closes its item once the copy is filed", keyedClose(code("lib/esign/addendum-signature-request.ts")))

    const silent = await mutated("lib/esign-webhooks/retain-provider-document.ts", "await recordRetentionOutcome(svc,", "void (svc,")
    db = world()
    const bad1 = (await sync(G.__F4.provider)).documents.find((d: any) => d.externalDocumentId === "certificate")
    G.__F4.certificateBody = "<html>error</html>"
    await silent.retainProviderDocument(db, { brokerageId: B, envelopeId: "ENV1", provider: "docusign", doc: bad1, documentType: "certificate_of_completion" })
    check("[control] without the escalation a failure leaves nothing for a person", db.tables.self_heal_events.length === 0)
    G.__F4.certificateBody = "%PDF-1.7 certificate"

    const addendum = code("lib/esign/addendum-signature-request.ts")
    const keyed = (x: string) => /providerDocumentId\(input\.brokerageId, input\.envelopeId, "combined"\)[\s\S]{0,120}?uploadDocument\(\{ documentId,/.test(x)
    check("[control] the finder rejects a random-id signed copy", !keyed('const r = await uploadDocument({ brokerageId: input.brokerageId })'))
    check("the addendum signed copy takes the envelope's derived id", keyed(addendum))
    const { providerDocumentId } = await load("lib/esign-webhooks/retain-provider-document.ts")
    const { uploadDocument } = await load("lib/documents/upload-document.ts")
    db = world()
    const up = () => uploadDocument({ documentId: providerDocumentId(B, "ENV1", "combined"), brokerageId: B, storageUrl: "docref://documents/x.pdf", scan: false })
    await up(); await up()
    check("two completions of one envelope file one signed copy", db.tables.documents.length === 1, db.tables.documents)
  })

  await sec("C  webhook: the envelope, not one signer, completes", async () => {
    const route = code("app/api/webhooks/docusign/route.ts")
    const oneSigner = (s: string) => /const isCompleted =[\s\S]{0,200}?recipient-completed/.test(s)
    check("[control] the finder sees the old completion test", oneSigner(`const isCompleted =\n  event === "envelope-completed"\n  || event === "recipient-completed"`))
    check("recipient-completed is not completion; a completed envelope is retained and a refusal is a 500", route.length > 0 && !oneSigner(route) && /retainSignedEnvelope\([\s\S]{0,200}?kept\.success[\s\S]{0,200}?status: 500/.test(route))
  })

  await sec("D  counter acceptance needs the signed counter", async () => {
    const OFFER = "22222222-2222-4222-8222-222222222222"
    const PORTAL = "u0000000-0000-4000-8000-000000000002"
    const offerWorld = (docs: any[]) => {
      const w: any = memSupabase({ users: [{ id: G.__F4.seat, brokerage_id: B, user_type: "agent" }, { id: PORTAL, brokerage_id: B, user_type: "contact" }], offers: [{ id: OFFER, brokerage_id: B, contact_id: "c1", transaction_id: null }], documents: docs, activities: [] })
      G.__F4.db = w; return w
    }
    const sigs = (...who: string[]) => ({ signatures: who.map((w) => ({ signer_role: w, signed: true })) })
    const doc = (o: any) => ({ id: "d1", brokerage_id: B, metadata: { linked_offer_id: OFFER, uploaded_by: G.__F4.seat }, document_type: "counter_offer", signature_completeness: sigs("buyer", "seller"), ...o })
    const accept = async (m: any) => m.respondToCounter({ offerId: OFFER, response: "accept" })
    const counter = await load("app/actions/buyer-offer/respond-to-counter.ts")
    let w = offerWorld([])
    const refused = await accept(counter)
    check("[adverse] no signed counter → refused with the next step, and no acceptance is recorded", refused.success === false && refused.blockerType === "signed_counter_required" && /fully signed counter|send it for signature/.test(refused.error ?? "") && w.tables.activities.length === 0, refused)
    const refuses = async (name: string, d: any) => { const wd = offerWorld([d]); const r = await accept(counter); check(`[adverse] ${name} → refused`, r.success === false && wd.tables.activities.length === 0, r) }
    await refuses("a buyer-signed pre-approval letter on the counter row", doc({ document_type: "pre_approval_letter", classification: "pre_approval_letter", signature_completeness: sigs("buyer") }))
    await refuses("a fully signed addendum on the counter row", doc({ document_type: "addendum", classification: "addendum" }))
    await refuses("a counter only the buyer signed", doc({ signature_completeness: sigs("buyer") }))
    await refuses("a counter only the seller signed", doc({ signature_completeness: sigs("seller") }))
    await refuses("another brokerage's counter", doc({ brokerage_id: "99999999-9999-4999-8999-999999999999" }))
    w = offerWorld([doc({})])
    const ok = await accept(counter)
    check("the counter signed by both → accepted", ok.success === true && w.tables.activities.length === 3, ok)
    offerWorld([doc({ signature_completeness: null, metadata: { linked_offer_id: OFFER, executed_attested_by: G.__F4.seat } })])
    check("an uploaded counter a person marked fully executed → accepted", (await accept(counter)).success === true)
    const envelope = doc({ document_type: "signed_contract", signature_completeness: null, metadata: { linked_offer_id: OFFER, upload_source: "provider_retained", external_document_id: "combined", is_signed: true } })
    offerWorld([envelope])
    check("[adverse] the envelope copy with no seller signature on record → refused", (await accept(counter)).success === false)
    w = offerWorld([envelope]); w.tables.offers[0].seller_signed_at = "2026-01-01T00:00:00Z"
    check("the counter envelope's completion beside the recorded seller signature → accepted", (await accept(counter)).success === true)
    await refuses("a fully signed counter a portal contact filed", doc({ metadata: { linked_offer_id: OFFER, uploaded_by: PORTAL, executed_attested_by: PORTAL } }))
    await refuses("a fully signed counter nobody on staff filed", doc({ metadata: { linked_offer_id: OFFER } }))
    offerWorld([doc({ classification: "addendum", metadata: { linked_offer_id: OFFER, executed_attested_by: G.__F4.seat } })])
    const marked = await accept(counter)
    check("[adverse] a staff mark does not override a file that reads as an addendum, and says why", marked.success === false && /reads as addendum/.test(marked.error ?? ""), marked)
    const trusting = await mutated("app/actions/buyer-offer/respond-to-counter.ts", "if (!envelopeCopy && !staff.has(filer(d) ?? \"\")) return false", "")
    offerWorld([doc({ metadata: { linked_offer_id: OFFER, uploaded_by: PORTAL } })])
    check("[control] without the filer check a portal upload accepts", (await accept(trusting)).success === true)

    const ROUTE = "app/api/offers/[offerId]/upload-document/route.ts"
    const route = await load(ROUTE)
    const post = async (m: any, seatType: string) => {
      const w = offerWorld([]); w.tables.users[0].user_type = seatType
      const form = new FormData(); form.append("file", new File([Buffer.from("%PDF-1.7")], "c.pdf", { type: "application/pdf" })); form.append("docType", "counter_offer")
      G.__F4.stored = 0
      const res = await m.POST(new Request("https://app.example.test/u", { method: "POST", body: form }), { params: Promise.resolve({ offerId: OFFER }) })
      return { status: res.status, stored: G.__F4.stored }
    }
    for (const seatType of ["contact", "vendor"]) { const r = await post(route, seatType); check(`[adverse] a ${seatType} seat cannot file onto an offer, mark or no mark`, r.status === 403 && r.stored === 0, r) }
    const staffPost = await post(route, "agent")
    check("staff file it", staffPost.status === 200 && staffPost.stored === 1, staffPost)
    const openDoor = await mutated(ROUTE, /\n  if \(!CRM_CONTACT_STAFF_USER_TYPES\.has\(actor\.user_type\)\)[^\n]*\n/, "\n")
    check("[control] without the staff gate a contact files it", (await post(openDoor, "contact")).stored === 1)
    const loose = await mutated("app/actions/buyer-offer/respond-to-counter.ts", 'some(isExecutedCounter)', 'some((d: any) => signaturesPresent(d.signature_completeness, ["buyer"]).missing.length === 0)')
    offerWorld([doc({ document_type: "pre_approval_letter", signature_completeness: sigs("buyer") })])
    check("[control] the any-buyer-signed-paper gate lets the pre-approval letter accept", (await accept(loose)).success === true)
  })

  await sec("E  CDA to title: verified sender, and the document itself", async () => {
    const portal = code("app/actions/cda-portal.ts")
    const placeholder = /from:\s*"closings@platform\.com"/
    check("[control] the finder sees the placeholder sender", placeholder.test(`from:          "closings@platform.com",`))
    check("neither CDA email names a placeholder sender; the send refuses without a link", portal.length > 0 && !placeholder.test(portal) && /if \(!cdaLink\) return/.test(portal))
    process.env.SECRETS_ENCRYPTION_KEY = "a".repeat(64)
    process.env.NEXT_PUBLIC_APP_URL = "https://app.example.test"
    const link = await load("lib/transactions/cda-title-link.ts")
    const doors = await load("lib/storage/signed-doc-url.ts")
    const crypto_ = await load("lib/security/secret-crypto.ts")
    const TXN = "44444444-4444-4444-8444-444444444444", CDA = "55555555-5555-4555-8555-555555555555"
    const cda = { id: CDA, transaction_id: TXN, brokerage_id: B, generated_pdf_url: `docref://documents/${B}/cda/${TXN}.pdf`, field_values: {} }
    const cdb: any = memSupabase({ closing_disclosure_agreement: [cda], transaction_documents: [], transactions: [{ id: TXN, brokerage_id: B }] })
    const sent = await link.signedCdaLink?.(cdb, cda)
    check("a secure link is issued for the filled CDA and not called signed", !!sent?.url && sent.signedCopy === false && /\/api\/documents\/open\?ref=.*&g=/.test(sent.url), sent)
    const u = sent ? new URL(sent.url) : null
    const opened = u ? await doors.openDocumentReference({ db: cdb, sealer: { seal: crypto_.encryptSecret, open: crypto_.decryptSecret, isSealed: crypto_.isEncrypted }, sign: async (b: string, p: string) => ({ ok: true, url: `https://signed.example/${b}/${p}`, ttlSeconds: 300 }), actor: async () => ({ ok: false, reason: "unauthenticated" }) }, u.searchParams.get("ref"), u.searchParams.get("g")) : null
    check("the title closer (no session) opens it through the real document door", opened?.status === 302, opened)
    check("[adverse] no CDA document → no link", (await link.signedCdaLink?.(cdb, { ...cda, generated_pdf_url: null })) === null)
    check("[adverse] a recorded outside-signed copy that cannot be found → no link (never the unsigned one instead)", (await link.signedCdaLink?.(cdb, { ...cda, field_values: { broker_esign: { mode: "external_signed", document_id: "66666666-6666-4666-8666-666666666666" } } })) === null)
    const noPurpose = await mutated("lib/storage/signed-doc-url.ts", /\n  cda_to_title: \{[^\n]*\n/, "\n")
    const m = noPurpose.mintDocumentShareGrant({ seal: crypto_.encryptSecret, open: crypto_.decryptSecret, isSealed: crypto_.isEncrypted }, { ref: cda.generated_pdf_url, purpose: "cda_to_title", brokerageId: B, rowId: CDA })
    check("[control] without the listed purpose no grant can be minted", m.ok === false)
  })

  console.log(`\n${failed === 0 ? "WAVE160_F4_PASS" : "WAVE160_F4_FAIL"} — ${passed} passed, ${failed} failed`)
  process.exit(failed === 0 ? 0 : 1)
}
main().catch((e) => { console.error(e); console.log("WAVE160_F4_FAIL — threw"); process.exit(1) })
