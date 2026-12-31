/**
 * scripts/wave159-yg-guard.ts (npm run test:wave159-yg)
 *
 * WAVE 159 ROUND QZ, pass 11 — LANE YG: the vendor portal (owner register OI-P7-2 certificate of insurance, OI-P6-3
 * availability) and the phone voice-consent box (OI-P9-5). The product's own actions run on a fake database and its own
 * components render with react-dom/server; source is read only comment-blanked (scripts/strip-comments.ts).
 *
 *   A. OWN ROW ONLY      an upload writes one document of the session vendor and tenant, never the vendor row or a booking.
 *   B. CROSS-VENDOR      a read or upload naming another vendor is refused with nothing written and nothing stored.
 *   C. PENDING           an upload reads "Waiting for brokerage review" until staff record that very file.
 *   D. CONSENT BOX       hidden when no consent is needed for anything the seat can do; shown when it is.
 *   E. AVAILABILITY      no column holds it: a NOT APPLIED packet, no trigger, no booking named, no code writing it yet.
 *
 * On the branch:  NODE_OPTIONS=--max-old-space-size=3072 npx tsx scripts/wave159-yg-guard.ts
 * Elsewhere:      W159YG_ROOT=<tree> ... · Calls no provider, database or network. Writes nothing.
 * BLIND SPOTS: the live RLS and storage policies are not exercised (no database); the vendor directory dialog is judged by
 * its source, not rendered; the packet SQL was proven on a local PostgreSQL by the lane, not by this guard.
 */
import { registerHooks } from "node:module"
import { readFileSync, existsSync, statSync } from "node:fs"
import { pathToFileURL } from "node:url"
import { join } from "node:path"
import { blankComments } from "./strip-comments"

const ROOT = process.env.W159YG_ROOT || process.cwd()
let passed = 0, failed = 0
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; console.log(`  PASS  ${name}`) }
  else { failed++; console.log(`  FAIL  ${name}${detail === undefined ? "" : `\n        ${String(typeof detail === "string" ? detail : JSON.stringify(detail)).slice(0, 700)}`}`) }
}
const section = (s: string) => console.log(`\n═══ ${s} ═══`)
const quiet = async <T,>(f: () => Promise<T> | T): Promise<any> => {
  const e = console.error, w = console.warn
  console.error = () => {}; console.warn = () => {}
  try { return await f() } catch (x) { return { __threw: String((x as Error)?.message ?? x).slice(0, 300) } } finally { console.error = e; console.warn = w }
}


// ── a fake database: filtered reads, counted updates, inserts, a storage bucket; every write is logged ──────────────
type Row = Record<string, any>
type World = { tables: Record<string, Row[]>; writes: { table: string; op: string; rows: number }[]; stored: string[]; removed: string[]; refuseInsert?: string; user: string | null }
const colOf = (r: Row, col: string) => (col.includes("->>") ? r[col.split("->>")[0]]?.[col.split("->>")[1]] : r[col])
function fakeDb(w: World) {
  const from = (table: string) => {
    const filters: ((r: Row) => boolean)[] = []
    let op = "select", payload: any = null, single = false, order: { c: string; asc: boolean } | null = null, limit = 1e9
    const exec = () => {
      const rows = (w.tables[table] ??= [])
      if (op === "insert" || op === "upsert") {
        if (w.refuseInsert === table) return { data: null, error: { message: "permission denied", code: "42501" } }
        const added = (Array.isArray(payload) ? payload : [payload]).map((p, i) => ({ id: `${table}-${rows.length + i + 1}`, created_at: new Date().toISOString(), verified_at: null, ...p }))
        rows.push(...added); w.writes.push({ table, op, rows: added.length })
        return { data: single ? added[0] : added, error: null }
      }
      let hit = rows.filter((r) => filters.every((f) => f(r)))
      if (op === "update" || op === "delete") {
        if (op === "update") hit.forEach((r) => Object.assign(r, payload))
        w.writes.push({ table, op, rows: hit.length })
        return { data: single ? hit[0] ?? null : hit.map((r) => ({ ...r })), error: null }
      }
      if (order) hit = [...hit].sort((a, b) => String(colOf(a, order!.c)).localeCompare(String(colOf(b, order!.c))) * (order!.asc ? 1 : -1))
      const out = hit.slice(0, limit).map((r) => ({ ...r }))
      return { data: single ? out[0] ?? null : out, error: null }
    }
    const b: any = new Proxy({}, {
      get(_t, prop: string) {
        if (prop === "then") return (res: any, rej: any) => Promise.resolve().then(exec).then(res, rej)
        return (...a: any[]) => {
          if (prop === "insert" || prop === "update" || prop === "upsert") { op = prop; payload = a[0] }
          else if (prop === "delete") op = "delete"
          else if (prop === "maybeSingle" || prop === "single") single = true
          else if (prop === "eq") filters.push((r) => colOf(r, a[0]) === a[1])
          else if (prop === "neq") filters.push((r) => colOf(r, a[0]) !== a[1])
          else if (prop === "is") filters.push((r) => (colOf(r, a[0]) ?? null) === a[1])
          else if (prop === "not") filters.push((r) => (colOf(r, a[0]) ?? null) !== a[2])
          else if (prop === "in") filters.push((r) => a[1].includes(colOf(r, a[0])))
          else if (prop === "order") order = { c: a[0], asc: a[1]?.ascending !== false }
          else if (prop === "limit") limit = a[0]
          return b
        }
      },
    })
    return b
  }
  const storage = { from: () => ({
    upload: async (path: string) => { w.stored.push(path); return { data: { path }, error: null } },
    remove: async (paths: string[]) => { w.removed.push(...paths); return { data: paths.map((name) => ({ name })), error: null } },
    createSignedUrl: async (path: string) => ({ data: { signedUrl: `https://x.invalid/${path}` }, error: null }),
  }) }
  return { from, storage, rpc: async () => ({ data: null, error: null }), auth: { getUser: async () => ({ data: { user: w.user ? { id: w.user } : null }, error: null }) } }
}

// ── seams (installed BEFORE any product module loads) ───────────────────────────────────────────────────────────────
const G = globalThis as any
G.__YG = { React: null as any, db: null as any }
const S = "globalThis.__YG"
const dataUrl = (c: string) => `data:text/javascript,${encodeURIComponent(c)}`
const STUBS: Record<string, string> = {
  "server-only": "export {}",
  "@/lib/supabase/service": `export function createServiceClient(){ return ${S}.db }`,
  "@/lib/supabase/server": `export async function createClient(){ return ${S}.db }`,
  "@/lib/supabase/client": `export function createClient(){ return ${S}.db }`,
  "next/navigation": `export function redirect(u){ throw new Error("NEXT_REDIRECT " + u) } export function useRouter(){ return { push(){}, replace(){}, refresh(){}, back(){} } } export function usePathname(){ return "/" } export function useSearchParams(){ return new URLSearchParams() }`,
  "next/link": `export default function Link(p) { const R = ${S}.React; const { href, children, prefetch, ...rest } = p; return R.createElement('a', { ...rest, href: String(href) }, children) }`,
  "next/cache": "export function revalidatePath(){} export function revalidateTag(){} export function unstable_cache(f){ return f }",
  "next/headers": "export async function headers(){ return new Map() } export async function cookies(){ return { get(){}, getAll(){ return [] }, set(){} } }",
  "@/lib/kernel/action-ledger": "export async function ledgerSessionAction(_m, fn){ return fn() } export async function withActionLedger(_m, fn){ return fn() }",
}
const ACTIONS_DIR = pathToFileURL(join(ROOT, "app/actions/")).href
function actionStub(file: URL): string {
  const names = [...readFileSync(file, "utf8").matchAll(/export\s+(?:async\s+)?(?:function|const|let)\s+([A-Za-z0-9_$]+)/g)].map((m) => m[1])
  return names.map((n) => `export const ${n} = async () => ({ ok: false, success: false, error: "guard stub" })`).join("\n") || "export {}"
}
function aliasPath(rel: string): string | null {
  for (const c of [rel, `${rel}.ts`, `${rel}.tsx`, `${rel}/index.ts`, `${rel}/index.tsx`]) { const p = join(ROOT, c); if (existsSync(p) && !statSync(p).isDirectory()) return p }
  return null
}
registerHooks({
  resolve(spec: string, ctx: any, next: any) {
    if (STUBS[spec] !== undefined) return { url: dataUrl(STUBS[spec]), shortCircuit: true }
    let target = spec
    if (spec.startsWith("@/components/")) { const a = aliasPath(`app/components/${spec.slice(13)}`) ?? aliasPath(`components/${spec.slice(13)}`); if (a) target = pathToFileURL(a).href }
    else if (spec.startsWith("@/")) { const a = aliasPath(spec.slice(2)); if (a) target = pathToFileURL(a).href }
    const r = next(target, ctx)
    const url = String(r?.url ?? "")
    const path = url.split("?")[0]
    // An action module a COMPONENT imports is a stub; the ones this guard drives are loaded with "?real".
    if (path.startsWith(ACTIONS_DIR) && /\.tsx?$/.test(path) && !url.includes("?real")) return { url: dataUrl(actionStub(new URL(path))), shortCircuit: true }
    return r
  },
})
globalThis.fetch = (async (u: unknown) => { throw new Error(`network refused in proof: ${String(u).slice(0, 80)}`) }) as typeof fetch
const load = async (p: string, query = ""): Promise<any> => {
  if (!existsSync(join(ROOT, p))) return { __err: `${p} absent` }
  try { return await import(pathToFileURL(join(ROOT, p)).href + query) } catch (e) { return { __err: String((e as Error)?.message ?? e).slice(0, 300) } }
}
const raw = (p: string) => (existsSync(join(ROOT, p)) ? readFileSync(join(ROOT, p), "utf8") : "")
const code = (p: string) => blankComments(raw(p))
const decode = (s: string) => s.replace(/&#x27;|&#39;|&apos;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, "&").replace(/&ldquo;|&rdquo;/g, '"')
const visible = (html: string) => decode(html.replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim()
const fn = (mod: any, name: string) => (typeof mod?.[name] === "function" ? mod[name] : null)

// ── the world: two tenants, three vendors; vera holds a role on VEN-1 only; an admin of each tenant ───────────────────
const BOOKINGS = () => [{ id: "bk-1", vendor_id: "ven-1", brokerage_id: "t-1", status: "scheduled", scheduled_date: "2027-01-05" }]
const world = (user: string | null = "u-vera"): World => ({
  user, writes: [], stored: [], removed: [],
  tables: {
    user_role_assignments: [{ user_id: "u-vera", vendor_id: "ven-1", brokerage_id: "t-1", role: "vendor" }],
    users: [{ id: "u-admin", brokerage_id: "t-1", user_type: "admin" }, { id: "u-other", brokerage_id: "t-2", user_type: "admin" }],
    vendors: [
      { id: "ven-1", brokerage_id: "t-1", name: "Lens Co", compliance_credentials: { insurance: { expiry: "2020-01-01", verified_at: "2019-01-01" } } },
      { id: "ven-2", brokerage_id: "t-1", name: "Other Co", compliance_credentials: null },
    ],
    client_documents: [{ id: "cd-2", brokerage_id: "t-1", document_type: "vendor_coi", document_url: "docref://client-documents/vendors/ven-2/coi/x.pdf", metadata: { vendor_id: "ven-2" }, created_at: "2026-12-01T00:00:00Z", verified_at: null, expiration_date: "2028-01-01", uploaded_by: "u-two" }],
    vendor_bookings: BOOKINGS(),
  },
})
const FUTURE = "2030-06-30"
const file = { name: "coi.pdf", type: "application/pdf", base64: Buffer.from("certificate").toString("base64") }

async function main() {
  console.log(`WAVE 159 ROUND QZ — LANE YG GUARD  root: ${ROOT === process.cwd() ? "worktree" : ROOT}`)
  const React = await import("react")
  const { renderToStaticMarkup } = await import("react-dom/server")
  G.__YG.React = React; G.React = React
  const h = React.createElement
  const render = (el: any): string => { try { return renderToStaticMarkup(el) } catch (e) { return `THREW ${String((e as Error)?.message ?? e).slice(0, 300)}` } }

  const DOCS = await load("app/actions/vendor-documents.ts", "?real")
  const VER = await load("app/actions/vendor-verification.ts", "?real")
  const upload = fn(DOCS, "uploadMyVendorCoiAction"), mine = fn(DOCS, "getMyVendorCoiAction"), record = fn(VER, "recordVendorInsuranceAction")
  const use = (w: World) => { G.__YG.db = fakeDb(w); return w }
  const run = async (f: any, ...a: any[]) => (f ? quiet(() => f(...a)) : { __absent: true })

  section("A · own row only; nothing else moves")
  const w = use(world())
  const before = JSON.stringify(w.tables.vendors), bookingsBefore = JSON.stringify(BOOKINGS())
  const up = await run(upload, { vendorId: "ven-1", file, expiry: FUTURE })
  const row = w.tables.client_documents.find((r) => r.id !== "cd-2")
  check("A1 the vendor's own upload succeeds and writes ONE document: its tenant, its vendor, its uploader, under its own storage folder",
    up?.success === true && row?.brokerage_id === "t-1" && row?.metadata?.vendor_id === "ven-1" && row?.uploaded_by === "u-vera" && row?.expiration_date === FUTURE
    && w.stored.length === 1 && w.stored[0].startsWith("vendors/ven-1/coi/") && String(row?.document_url).startsWith("docref://client-documents/vendors/ven-1/coi/"), { up, row, stored: w.stored })
  // PIN MOVED (round QZ pass 11, lane YL — the coverage ledger's rule asks for evidence on this path: uploadMyVendorCoiAction now
  // writes the same DOCUMENT_UPLOADED lifecycle row its sibling uploadVendorJobDocument writes). The rule held is unchanged: the
  // only BUSINESS write is that document — never the vendor row, never a booking. The one other row allowed is that audit row, for
  // this document, and nothing else.
  const onlyTheDocument = (writes: ReadonlyArray<{ table: string; op: string }>, audit: ReadonlyArray<any>, docId: string | undefined) => {
    const kinds = writes.map((x) => `${x.table}:${x.op}`)
    const extra = kinds.filter((k) => k !== "client_documents:insert")
    return kinds.filter((k) => k === "client_documents:insert").length === 1
      && extra.every((k) => k === "lifecycle_events:insert") && extra.length <= 1
      && audit.every((e) => e?.event_type === "document_uploaded" && e?.entity_id === docId)
  }
  check("A2 the only write is that document (plus its one DOCUMENT_UPLOADED audit row) — never the vendor row (its expiry drives suspension) and never a booking",
    !!row && onlyTheDocument(w.writes, w.tables.lifecycle_events ?? [], row?.id) && JSON.stringify(w.tables.vendors) === before && JSON.stringify(w.tables.vendor_bookings) === bookingsBefore, { writes: w.writes, audit: w.tables.lifecycle_events })
  const probe = use(world()); await (G.__YG.db as any).from("vendor_bookings").update({ status: "cancelled" }).eq("id", "bk-1")
  check("A2 POSITIVE CONTROL — the write log and the booking comparison see a moved booking, and the write rule fails a vendor-row write and an audit row about another entity",
    probe.writes.some((x) => x.table === "vendor_bookings") && JSON.stringify(probe.tables.vendor_bookings) !== bookingsBefore
    && !onlyTheDocument([{ table: "client_documents", op: "insert" }, { table: "vendors", op: "update" }], [], "d1")
    && !onlyTheDocument([{ table: "client_documents", op: "insert" }, { table: "lifecycle_events", op: "insert" }], [{ event_type: "document_uploaded", entity_id: "other" }], "d1")
    && onlyTheDocument([{ table: "client_documents", op: "insert" }], [], "d1"))
  const wr = use(world()); wr.refuseInsert = "client_documents"
  const refused = await run(upload, { vendorId: "ven-1", file, expiry: FUTURE })
  check("A3 a refused document row is SAID and the stored file is taken back", refused?.success === false && wr.stored.length === 1 && wr.removed.join() === wr.stored.join(), { refused, removed: wr.removed })
  const we = use(world())
  const stale = await run(upload, { vendorId: "ven-1", file, expiry: "2001-01-01" })
  check("A4 an expired certificate is refused before anything is stored", stale?.success === false && we.stored.length === 0 && we.writes.length === 0, stale)

  section("B · another vendor's certificate is out of reach")
  const x = use(world())
  const xUp = await run(upload, { vendorId: "ven-2", file, expiry: FUTURE })
  const xRead = await run(mine, "ven-2")
  check("B1 naming another vendor refuses the upload — nothing written, nothing stored", !!upload && xUp?.success === false && x.writes.length === 0 && x.stored.length === 0, xUp)
  check("B2 naming another vendor refuses the read", !!mine && xRead?.ok === false && !JSON.stringify(xRead).includes("ven-2/coi"), xRead)
  const own = await run(mine, "ven-1")
  check("B3 POSITIVE CONTROL — the vendor's own read answers with its own record and NOT the other vendor's upload",
    own?.ok === true && own.insurance?.expiry === "2020-01-01" && own.latestUpload === null, own)
  use(world(null))
  const anon = await run(upload, { vendorId: "ven-1", file, expiry: FUTURE })
  check("B4 no session, no upload", !!upload && anon?.success === false, anon)

  section("C · waiting until tenant staff record that file")
  const c = use(world())
  await run(upload, { vendorId: "ven-1", file, expiry: FUTURE })
  const pending = await run(mine, "ven-1")
  check("C1 the upload reads not reviewed, and the brokerage's record still shows the old expiry",
    pending?.ok === true && !!pending.latestUpload && pending.latestUpload.reviewedAt === null && pending.insurance.expiry === "2020-01-01", pending)
  const ref = pending?.latestUpload?.ref as string
  const rec = { vendorId: "ven-1", carrier: "Acme", policyNumber: "GL-1", coverageAmount: 1000000, effectiveDate: "2026-12-01", expiry: FUTURE }
  c.user = "u-admin"
  await run(record, { ...rec, certificateUrl: "https://elsewhere.invalid/other.pdf" })
  c.user = "u-vera"
  check("C2 recording some OTHER certificate leaves the upload waiting", (await run(mine, "ven-1"))?.latestUpload?.reviewedAt === null && !!ref)
  c.user = "u-other"
  const foreign = await run(record, { ...rec, certificateUrl: ref })
  check("C3 another tenant's admin neither records it nor stamps it reviewed",
    !!ref && foreign?.success === false && c.tables.client_documents.every((r) => r.verified_at === null), foreign)
  c.user = "u-admin"
  const done = await run(record, { ...rec, certificateUrl: ref })
  c.user = "u-vera"
  const after = await run(mine, "ven-1")
  check("C4 the existing verification door records that file → the upload reads reviewed and the record carries the new expiry",
    done?.success === true && !!after?.latestUpload?.reviewedAt && after.insurance.expiry === FUTURE && c.tables.client_documents.find((r) => r.id === "cd-2")?.verified_at === null, { done, after })
  const CARD = await load("app/vendor/documents/w9-card.tsx")
  const card = (reviewedAt: string | null) => (CARD.VendorCoiCard ? visible(render(h(CARD.VendorCoiCard, { vendorId: "ven-1", coi: { ok: true, insurance: { expiry: "2030-06-30", label: "Insured", carrier: "Acme" }, latestUpload: { href: "/api/documents/open?ref=x", ref: "x", statedExpiry: FUTURE, uploadedAt: "2026-12-20T00:00:00Z", reviewedAt } } }))) : "")
  check("C5 the portal card says waiting, and shows the expiry date", /Waiting for brokerage review/.test(card(null)) && card(null).includes("2030-06-30"), card(null))
  check("C5 POSITIVE CONTROL — a reviewed upload does not say waiting", /Reviewed by your brokerage/.test(card("2026-12-21")) && !/Waiting for brokerage review/.test(card("2026-12-21")), card("2026-12-21"))
  check("C6 the vendor's documents page mounts the card from the gated read", /getMyVendorCoiAction\(vendorId\)/.test(code("app/vendor/documents/page.tsx")) && /<VendorCoiCard\b/.test(code("app/vendor/documents/page.tsx")))
  const dirPage = code("app/dashboard/vendors/page.tsx"), dirClient = code("app/dashboard/vendors/vendor-directory-client.tsx")
  check("C7 brokerage staff see it: the directory reads waiting uploads pinned to the session's brokerage and shows them by the vendor and in the insurance dialog",
    /\.eq\("brokerage_id", profile\.brokerage_id\)\s*\.eq\("document_type", VENDOR_COI_DOCUMENT_TYPE\)/.test(dirPage) && /pendingCoiByVendor=\{pendingCoiByVendor\}/.test(dirPage)
    && /data-testid="coi-waiting"/.test(dirClient) && /Open the uploaded certificate/.test(dirClient))

  section("D · the voice-consent box shows only when a consent is needed")
  const PC = await load("app/dashboard/admin/phone-settings/phone-settings-client.tsx")
  const settings = (over: Row = {}) => ({ autoProvisionPhoneNumbers: false, defaultIsaVoiceId: null, twilioSubaccountSid: null, brokerageName: "Harbor", canChangeSettings: true, ...over })
  const status = (voiceKind: string, usable: boolean) => ({ voiceId: null, voiceKind, consentState: voiceKind === "clone" ? "missing" : "not_needed", speaksOnCalls: voiceKind !== "clone", refusalMessage: null, neutralVoiceLabel: null, allowedUses: [], useLabels: {}, wording: { version: "v1", attestation: "I attest.", approval: "APPROVED" }, provider: { provider: "p", product: "x", kind: "k", url: "https://example.invalid", statement: "confirm", usable, heldReason: usable ? null : "held" } })
  const page = (st: any, over: Row = {}) => (PC.PhoneSettingsClient ? render(h(PC.PhoneSettingsClient, { initialSettings: settings(over), genericVoices: [], allowanceStatus: null, isaVoiceConsent: st })) : "")
  const box = (html: string) => /data-testid="isa-voice-consent"/.test(html)
  const shut = page(status("none", false))
  check("D1 nothing chosen and recording shut → no box (and no box for a stock voice)", shut.length > 500 && !box(shut) && !box(page(status("stock", false))))
  check("D2 a seat the writer refuses, with recording open and no clone → no box", !!PC.PhoneSettingsClient && !box(page(status("none", true), { canChangeSettings: false })))
  check("D3 POSITIVE CONTROL — a cloned voice, a seat that can record one, or a check that failed → the box shows",
    box(page(status("clone", false))) && box(page(status("none", true))) && box(page(null)))
  const shutText = visible(shut)
  // WORDING MOVED 2026-12-30 (owner ruling "clear the counsel wording"): the sentence was "…turns it on, after counsel's decision, in a
  // platform update."; the decision is the owner's. Who turns it on and where are still required word for word (control below).
  const namesWhoAndWhere = (t: string) => t.includes("Recording a custom voice opens once spoken consent can be recorded.") && /The platform's owner turns it on in a platform update\. No setting here or in your brokerage does\./.test(t) && !/counsel/i.test(t)
  check("D4 the closed recording row keeps its sentence and names who turns it on and where",
    namesWhoAndWhere(shutText), /Recording a custom voice[^.]*\.[^.]*\.[^.]*\./.exec(shutText)?.[0])
  check("D4 CONTROL the sentence check refuses the retired counsel wording and a row that drops where it is turned on",
    !namesWhoAndWhere("Recording a custom voice opens once spoken consent can be recorded. The platform's owner turns it on, after counsel's decision, in a platform update. No setting here or in your brokerage does.")
      && !namesWhoAndWhere("Recording a custom voice opens once spoken consent can be recorded. The platform's owner turns it on. No setting here or in your brokerage does."))
  const unknownText = visible(page(null))
  check("D5 when the check did not run, nothing is claimed about who turns it on", /platform's owner turns it on/.test(shutText) && unknownText.includes("Recording a custom voice opens") && !/platform's owner turns it on/.test(unknownText))
  const NP = code("lib/did/contract.ts")
  check("D6 CONTROL (holds on both trees) — the sentence matches the code: IVC is held by a constant only a platform change lifts", /export const IVC_OWNER_DECISION = "held" as/.test(NP))

  section("E · availability: a packet, not storage and not a screen")
  const sql = raw("supabase/migrations/m1599-a-vendor-states-its-own-availability.sql")
  const exec = sql.split("\n").filter((l) => !/^\s*--/.test(l)).join("\n")
  check("E1 the packet is NOT APPLIED and adds the column with its shape check", sql.startsWith("-- OWNER SQL PACKET — NOT APPLIED — Wave 159\n") && /ALTER TABLE public\.vendors ADD COLUMN availability jsonb/.test(exec) && /vendors_availability_shape CHECK/.test(exec))
  const touches = (s: string) => /vendor_bookings|vendor_assignments|CREATE\s+TRIGGER/i.test(s)
  check("E2 it moves and cancels no booking (no booking table, no trigger)", exec.length > 0 && !touches(exec))
  check("E2 POSITIVE CONTROL — the finder sees a trigger on bookings", touches("create trigger x on public.vendor_bookings"))

  section("chain")
  const pkg = JSON.parse(raw("package.json") || "{}")
  check("R1 package.json runs test:wave159-yg in the chain exactly once",
    pkg?.scripts?.["test:wave159-yg"] === "tsx scripts/wave159-yg-guard.ts" && (String(pkg?.scripts?.guard ?? "").match(/npm run test:wave159-yg(?![\w-])/g) ?? []).length === 1)

  console.log(`\n${passed} passed, ${failed} failed · ${failed ? "WAVE159_YG_FAIL" : "WAVE159_YG_PASS"}`)
  console.log("BLIND SPOTS: live RLS/storage policies not exercised; the directory dialog is judged by source; the packet SQL is not executed here.")
  process.exit(failed ? 1 : 0)
}
main().catch((e) => { console.error(e); process.exit(1) })
