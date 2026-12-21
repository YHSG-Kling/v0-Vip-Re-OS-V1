#!/usr/bin/env tsx
/**
 * scripts/wave159-qt-guard.ts — wave 159, round QZ, lane QT. THE TEMPLATE GALLERY IN THE APP and THE TEMPLATES' PRINT WORK.
 * Gates: QZ21 (the gallery used across the app, not only inside the editor; every template a finished piece), Z04 (the two-sided
 * tri-fold's code side: panel order, safe zones, fine print, bleed, QR — the physical print is OWNER-HELD), Z06 (the families:
 * editable, SVG / PNG / PDF, no clipping), and the box's first piece renamed to the Seller Prep Booklet (owner 2026-12-15: "presentation
 * deck is for a presentation for the agent and doesn't actually go in the kit"). Accountable manager: asset_manager (co-owners
 * campaign_orchestrator, compliance_officer) — no new manager key.
 *
 * Drives the REAL doors on scripts/in-memory-supabase.ts (lib/design-studio/design-store.ts loadDesignStudio, createDesign,
 * readDesign, saveDesign, placeDesignQr, exportDesign) and the real pure functions (lib/design-studio/design-document.ts), reading
 * every result back from the stored row, the evidence row, the SVG text and the PDF's own boxes (pdf-lib).
 *
 * Run:  NODE_OPTIONS=--max-old-space-size=3072 npx tsx scripts/wave159-qt-guard.ts      (npm run test:wave159-qt)
 * Base: W159QT_ROOT=<pre-lane tree> … — every NEGATIVE and every "(absent at base)" POSITIVE is RED there.
 *
 * SIMULATED: in-memory database; every network request is counted and refused; the brands, people and listings are invented here.
 * The gallery's React view is rendered to static markup through designStudioEditorProofSeam.GalleryView (its server actions are
 * inert stubs). Blind spots, published: that markup is not laid out or clicked in a browser here (the lane's Playwright renders
 * are the visual evidence); the entry links are read from stripped source, not clicked; the physical fold and print are OWNER-HELD.
 */
import { existsSync, readFileSync, statSync } from "node:fs"
import { join } from "node:path"
import { pathToFileURL } from "node:url"
import { registerHooks, createRequire } from "node:module"
import { stripComments } from "./strip-comments"
import { memSupabase } from "./in-memory-supabase"
// PROOF REACH: the modules below load at runtime from W159QT_ROOT (load()); these erased type-only imports state the dependency.
import type {} from "../lib/design-studio/design-document"
import type {} from "../lib/design-studio/design-store"
import type {} from "../lib/listing-presentation/presell-policy"

const ROOT = process.env.W159QT_ROOT || process.cwd()
let passed = 0, failed = 0
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; console.log(`  ✓ ${name}`) } else { failed++; console.log(`  ✗ ${name}${detail !== undefined ? `\n      ${JSON.stringify(detail)?.slice(0, 700)}` : ""}`) }
}
async function t(name: string, body: () => Promise<boolean | [boolean, unknown]> | boolean | [boolean, unknown]) {
  try { const r = await body(); if (Array.isArray(r)) check(name, r[0], r[1]); else check(name, r) } catch (e) { check(name, false, `could not run: ${(e as Error)?.message ?? e}`) }
}
const section = (s: string) => console.log(`\n═══ ${s} ═══`)
const raw = (f: string) => { const p = join(ROOT, f); return existsSync(p) ? readFileSync(p, "utf8") : "" }

// ── seams (installed BEFORE any app module loads) ────────────────────────────────────────────────────────────────────
const NET: string[] = []
globalThis.fetch = (async (url: unknown) => { NET.push(String(url).slice(0, 80)); throw new Error("network refused by the proof") }) as typeof fetch
const BY_SPEC: Record<string, string> = { "server-only": "export {}", "next/cache": "export function revalidatePath(){}; export function revalidateTag(){}; export function unstable_noStore(){}" }
function aliasPath(rel: string): string | null {
  for (const c of [rel, `${rel}.ts`, `${rel}.tsx`, `${rel}/index.ts`]) { const p = join(ROOT, c); if (existsSync(p) && !statSync(p).isDirectory()) return p }
  return null
}
// The gallery view's own server actions are inert here (the doors are driven directly below): each export of the action file the
// studio's components import becomes a stub that refuses, so loading the view reaches no session, database or network.
function actionStub(file: string): string {
  const names = new Set<string>()
  for (const m of readFileSync(file, "utf8").matchAll(/export\s+(?:async\s+)?(?:function|const|let)\s+([A-Za-z0-9_$]+)/g)) names.add(m[1])
  return [...names].map((n) => `export const ${n} = async () => ({ ok: false, error: "proof stub" })`).join("\n") || "export {}"
}
registerHooks({
  resolve(spec: string, ctx: any, next: any) {
    if (BY_SPEC[spec] !== undefined) return { url: `data:text/javascript,${encodeURIComponent(BY_SPEC[spec])}`, shortCircuit: true }
    if (spec.startsWith("@/app/actions/") && String(ctx.parentURL ?? "").includes("/app/dashboard/marketing/studio/")) { const a = aliasPath(spec.slice(2)); if (a) return { url: `data:text/javascript,${encodeURIComponent(actionStub(a))}`, shortCircuit: true } }
    const aliased = spec.startsWith("@/") ? aliasPath(spec.slice(2)) : null
    return aliased ? { url: pathToFileURL(aliased).href, shortCircuit: true } : next(spec, ctx)
  },
})
const load = async (p: string): Promise<any> => { if (!existsSync(join(ROOT, p))) throw new Error(`${p} does not exist in ${ROOT}`); return import(pathToFileURL(join(ROOT, p)).href) }
const quiet = async <T = any,>(fn: () => Promise<T>): Promise<T> => {
  const w = console.warn, e = console.error, l = console.log
  console.warn = () => {}; console.error = () => {}; console.log = () => {}
  try { return await fn() } finally { console.warn = w; console.error = e; console.log = l }
}
const fn = (o: any, name: string) => { if (typeof o?.[name] !== "function") throw new Error(`${name} is absent in this tree`); return o[name] }
const req = createRequire(join(process.cwd(), "package.json"))
const sharp = req("sharp")
const pdfLib = req("pdf-lib")

// ── fixtures (invented) ──────────────────────────────────────────────────────────────────────────────────────────
const id = (p: string, n: number) => `${p}${String(n).padStart(7, "0")}-0000-4000-8000-000000001597`
const BA = id("a", 1), BB = id("b", 1), UA = id("1", 1), UB = id("1", 2), AGA = id("2", 1), AGB = id("2", 2)
const LST = id("4", 1), LST_OUT = id("4", 2), LST_B = id("4", 3), PHOTO = id("5", 1)
const STORE = "https://store.fixture.test"
const BRANDS: Record<string, any> = {
  A: { brokerageName: "Tidewater Lane Realty LLC", displayName: "Tidewater Lane Homes", agentName: "Rowan Pike", phone: "(555) 013-4400", website: "tidewater.example", tagline: "Shoreline homes, plainly shown", licenseLine: "License # SA-0077112 (FL)", brokerageLicenseLine: "Brokerage License # BK-5566778 (FL)", primary: "#123d5a", secondary: "#d8c08a", accent: "#2e8a7a", logoUrl: `${STORE}/a/logo.png`, fairHousing: "Equal Housing Opportunity.", fontFamily: null },
  B: { brokerageName: "Cedar and Stone Realty Inc.", displayName: "Cedar & Stone Realty", agentName: "Priya Okafor", phone: "(555) 014-7788", website: "cedarstone.example", tagline: null, licenseLine: "License # ER-100245 (CO)", brokerageLicenseLine: null, primary: "#1f4d3a", secondary: "#e3c9a0", accent: "#c0532a", logoUrl: `${STORE}/b/logo.png`, fairHousing: "Equal Housing Opportunity.", fontFamily: null },
  C: { brokerageName: "Northlight Brokers LLC", displayName: "Northlight", agentName: "Sam Ortega", phone: "(555) 015-0001", website: "northlight.example", tagline: "Homes, honestly", licenseLine: "License # 01234567 (CA)", brokerageLicenseLine: null, primary: "#3a2a5e", secondary: "#f2d36b", accent: "#7a5cc4", logoUrl: null, fairHousing: "Equal Housing Opportunity.", fontFamily: null },
}
const actor = (userId: string, brokerageId: string) => ({ userId, brokerageId, userType: "agent", agentId: null })
const scene = (sky: string) => Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="2400" height="1800"><rect width="2400" height="1800" fill="${sky}"/><rect y="1260" width="2400" height="540" fill="#5a8a4a"/></svg>`)

async function world(scopeIds: string[] | null = null) {
  const usr = (uid: string, b: string) => ({ id: uid, brokerage_id: b, user_type: "agent", platform_role: null, location_id: null, team_id: null, email: `seat-${uid.slice(-2)}@example.test`, first_name: "Seat", last_name: uid.slice(-2), deleted_at: null })
  const files: Record<string, Uint8Array> = {
    [`${STORE}/a/photo.jpg`]: new Uint8Array(await sharp(scene("#6fb3d8")).jpeg({ quality: 85 }).toBuffer()),
    [`${STORE}/a/logo.png`]: new Uint8Array(await sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="600" height="200"><rect width="600" height="200" fill="#ffffff"/><path d="M40 150 L100 50 L160 150 Z" fill="#123d5a"/></svg>`)).png().toBuffer()),
  }
  const lst = (lid: string, b: string, address: string) => ({ id: lid, brokerage_id: b, address, city: "Seaview", state: "FL", zip: "32000", list_price: 615000, bedrooms: 3, bathrooms: 2, sqft: 1840, public_remarks: "Light through every room, a screened porch and a fenced yard.", open_house_event_date: null, deleted_at: null })
  const db = memSupabase({
    brokerages: [{ id: BA, name: "Tidewater" }, { id: BB, name: "Elsewhere" }],
    users: [usr(UA, BA), usr(UB, BB)],
    agents: [{ id: AGA, user_id: UA, brokerage_id: BA, bio: null, is_active: true }, { id: AGB, user_id: UB, brokerage_id: BB, bio: null, is_active: true }],
    organization_members: [], team_members: [], user_role_assignments: [], contacts: [], brokerage_settings: [], locations: [], teams: [],
    marketing_assets: [{ id: PHOTO, brokerage_id: BA, agent_user_id: UA, visibility_scope: "agent", asset_type: "image", asset_name: "Fixture photo", asset_url: `${STORE}/a/photo.jpg`, thumbnail_url: null, rights: { source: "tenant_upload", attribution: "Photo taken by the agent (fixture)" }, metadata: {}, approval_status: "approved" }],
    listings: [lst(LST, BA, "12 Pier Road"), lst(LST_OUT, BA, "40 Dune Walk"), lst(LST_B, BB, "7 Other Tenant Way")],
    listing_media: [], qr_codes: [{ id: id("6", 1), slug: "qt-fold", brokerage_id: BA, is_active: true }], agent_action_ledger: [], cma_reports: [], cma_comparables: [],
  }, { uuidIds: true })
  const deps = {
    client: db as any, now: new Date("2026-12-16T15:00:00Z"), brand: async () => ({ ...BRANDS.A }),
    fetchImage: async (u: string) => files[u] ?? null,
    host: async (_s: unknown, path: string) => `docref://documents/${path}`,
    mintQr: async () => ({ status: "placed", qrCodeId: id("6", 1), slug: "qt-fold", scanUrl: "https://app.example.test/qr/qt-fold" }),
    // the actor's listing scope: tenant-pinned, and (when given) narrowed to the listings this seat may design for
    listingScope: async (_svc: unknown, a: any) => ({ ok: true, apply: (q: any) => (scopeIds ? q.eq("brokerage_id", a.brokerageId).in("id", scopeIds) : q.eq("brokerage_id", a.brokerageId)) }),
  }
  return { db, deps }
}

// ── the entry links: every place in the app the gallery is opened from ─────────────────────────────────────────────
const ENTRIES: Array<{ file: string; where: string; purposes: string[]; listing: boolean }> = [
  { file: "app/dashboard/listings/[id]/lifecycle/page.tsx", where: "a listing's page", purposes: ["listing"], listing: true },
  { file: "app/crm/contacts/[contactId]/page.tsx", where: "a contact's page (CRM)", purposes: ["seller", "buyer", "stay_in_touch"], listing: false },
  { file: "app/settings/branding/page.tsx", where: "the brand kit (settings)", purposes: ["brand"], listing: false },
  { file: "app/academy/page.tsx", where: "the Academy", purposes: ["learning"], listing: false },
  { file: "app/components/command-palette-items.ts", where: "the command palette (every page)", purposes: [], listing: false },
]
/** (quiet() swaps the console out and back: calls to it run one after another, never side by side.) */
/** The gallery links a source file writes: every quoted or template literal that opens the studio with design=gallery. Comments are
 *  stripped first (a tombstone or a comment naming the link is not a link). `${…}` holes are filled with each sample value they
 *  could take: a listing id for a listing hole, each purpose word for a purpose hole. */
function galleryLinks(src: string): string[] {
  const code = stripComments(src)
  const out: string[] = []
  for (const m of code.matchAll(/(["'`])(\/dashboard\/marketing\/studio\?[^"'`]*design=gallery[^"'`]*)\1/g)) out.push(m[2])
  return out
}
/** The gallery links a source file BUILDS (wave 159 round QZ, lane QB — the five entry links now call the one builder instead of
 *  writing its output out by hand): every call of designGalleryHref in stripped source, each argument read as written — a quoted
 *  purpose word, an identifier (a hole: each purpose the entry names), null or nothing; a `{ listingId }` object carries the listing.
 *  Each call is then EVALUATED through the real builder, so the link checked below is the one the page actually renders. */
function galleryCalls(src: string): Array<{ purpose: string | null; hole: boolean; listing: boolean }> {
  const code = stripComments(src)
  const out: Array<{ purpose: string | null; hole: boolean; listing: boolean }> = []
  for (const m of code.matchAll(/\bdesignGalleryHref\(\s*([^)]*?)\s*\)/g)) {
    const [first = "", ...rest] = m[1].split(/,(?![^{]*\})/).map((s) => s.trim())
    const word = /^(["'`])([A-Za-z_]+)\1$/.exec(first)
    out.push({ purpose: word ? word[2] : null, hole: !word && /^[A-Za-z_$][\w$]*$/.test(first) && first !== "null" && first !== "undefined", listing: rest.some((r) => /^\{\s*listingId(?:\s*:\s*listingId)?\s*\}$/.test(r)) })
  }
  return out
}
function built(c: { purpose: string | null; hole: boolean; listing: boolean }, purposes: string[], href: (p: string | null, o: { listingId?: string | null }) => string): string[] {
  return (c.hole ? purposes : [c.purpose]).map((p) => href(p, c.listing ? { listingId: LST } : {}))
}
function expand(link: string, purposes: string[]): string[] {
  const filled = link.replace(/\$\{\s*listingId\s*\}/g, LST)
  if (!/\$\{/.test(filled)) return [filled]
  return purposes.map((p) => filled.replace(/\$\{[^}]*\}/, p))
}

async function main() {
  console.log(`WAVE 159 QT — the template gallery in the app, the templates' print work (root: ${ROOT === process.cwd() ? "worktree" : ROOT})`)
  const D = await load("lib/design-studio/design-document.ts")
  const S = await load("lib/design-studio/design-store.ts")
  const P = await load("lib/listing-presentation/presell-policy.ts")
  const C = await load("lib/design-studio/template-copy.ts")
  const T = D.DESIGN_TEMPLATES as any[]

  // ═══ QZ21 · ONE LINK, ONE READER, EVERY TEMPLATE IN A PURPOSE ══════════════════════════════════════════════════════
  section("QZ21 · the gallery's one link and one reader; every template serves a purpose")
  await t("QZ21 POSITIVE (absent at base) · the link round-trips: designGalleryHref(purpose, listing) read back by readDesignGalleryRequest gives the same purpose and listing, for every purpose, on the studio's Command tab", () => {
    const href = fn(D, "designGalleryHref"), read = fn(D, "readDesignGalleryRequest")
    const purposes = Object.keys(D.DESIGN_GALLERY_PURPOSES)
    const rows = [null, ...purposes].map((p) => { const h = href(p, { listingId: LST }); const q = new URL(h, "https://app.example.test"); return { h, ok: q.pathname === "/dashboard/marketing/studio" && q.searchParams.get("tab") === "command" && q.searchParams.get("design") === "gallery" && JSON.stringify(read({ purpose: q.searchParams.get("for"), listingId: q.searchParams.get("listing") })) === JSON.stringify({ purpose: p, listingId: LST }) } })
    return [purposes.length >= 5 && rows.every((r) => r.ok), rows.filter((r) => !r.ok)]
  })
  await t("QZ21 NEGATIVE · a purpose outside the vocabulary and a listing that is not a uuid read as NONE (the whole gallery, no listing) — never passed on", () => {
    const read = fn(D, "readDesignGalleryRequest")
    const r = [read({ purpose: "admin", listingId: "'; drop table listings" }), read({ purpose: "__proto__", listingId: `${LST} ` }), read(null)]
    return [r.every((x: any) => x.purpose === null && x.listingId === null), r]
  })
  await t("QZ21 POSITIVE · every template serves at least one purpose, every purpose offers at least three templates, and a purpose ORDERS the gallery (its templates first, then all the rest — none hidden, none twice)", () => {
    // The purposes a type serves, read through the gallery's own ordering (designGalleryOrder is the one production caller of the
    // module-private designGalleryPurposesOf): a one-template list puts that template FIRST exactly when it serves the purpose.
    const order = fn(D, "designGalleryOrder")
    const of = (type: string) => Object.keys(D.DESIGN_GALLERY_PURPOSES).filter((p) => order([{ id: "probe", artifactType: type }], p).first.length === 1)
    const orphans = T.filter((x) => of(x.artifactType).length === 0).map((x) => x.id)
    const thin = Object.keys(D.DESIGN_GALLERY_PURPOSES).filter((p) => T.filter((x) => of(x.artifactType).includes(p)).length < 3)
    const whole = Object.keys(D.DESIGN_GALLERY_PURPOSES).every((p) => { const o = order(T, p); const ids = [...o.first, ...o.rest].map((x: any) => x.id); return ids.length === T.length && new Set(ids).size === T.length && o.first.every((x: any) => of(x.artifactType).includes(p)) && o.rest.every((x: any) => !of(x.artifactType).includes(p)) })
    return [orphans.length === 0 && thin.length === 0 && whole, { orphans, thin }]
  })

  section("QZ21 · the gallery is opened from across the app (stripped source; each link read back through the one reader)")
  check("[control] the link finder sees a gallery link in a specimen (quoted and template-literal) and ignores one in a comment and one that is not the gallery",
    galleryLinks(`const a = "/dashboard/marketing/studio?tab=command&design=gallery&for=brand"; const b = \`/dashboard/marketing/studio?tab=command&design=gallery&for=listing&listing=\${listingId}\``).length === 2
    && galleryLinks(`// "/dashboard/marketing/studio?tab=command&design=gallery"\nconst c = "/dashboard/marketing/studio?tab=blog"`).length === 0)
  check("[control] the builder-call finder reads each call's purpose (quoted word, hole, none) and listing from a specimen, and ignores a call in a comment and the import",
    JSON.stringify(galleryCalls(`import { designGalleryHref } from "@/lib/design-studio/gallery-link"\nconst a = designGalleryHref("brand"); const b = designGalleryHref(designFor); const c = designGalleryHref("listing", { listingId }); const d = designGalleryHref()\n// designGalleryHref("learning")`))
      === JSON.stringify([{ purpose: "brand", hole: false, listing: false }, { purpose: null, hole: true, listing: false }, { purpose: "listing", hole: false, listing: true }, { purpose: null, hole: false, listing: false }]))
  for (const e of ENTRIES) {
    await t(`QZ21 POSITIVE (absent at base) · ${e.where} opens the gallery${e.purposes.length ? ` for ${e.purposes.join(" / ")}` : ""}${e.listing ? " with its listing" : ""} — ${e.file}`, () => {
      const read = fn(D, "readDesignGalleryRequest"), href = fn(D, "designGalleryHref")
      const links = [...galleryLinks(raw(e.file)).flatMap((l) => expand(l, e.purposes)), ...galleryCalls(raw(e.file)).flatMap((c) => built(c, e.purposes, href))]
      const rows = links.map((l) => { const q = new URL(l, "https://app.example.test"); const r = read({ purpose: q.searchParams.get("for"), listingId: q.searchParams.get("listing") }); return { l, r, same: href(r.purpose, { listingId: r.listingId }) === l } })
      const purposesSeen = new Set(rows.map((x) => x.r.purpose))
      return [rows.length > 0 && rows.every((x) => x.same) && (e.purposes.length === 0 ? purposesSeen.has(null) : e.purposes.every((p) => purposesSeen.has(p))) && (!e.listing || rows.some((x) => x.r.listingId === LST)), rows]
    })
  }
  await t("QZ21 POSITIVE (absent at base) · the studio page reads the link and opens the Command tab on the gallery; the request is carried page → studio client → Command Center → the editor, which reads it through the one reader", () => {
    const page = stripComments(raw("app/dashboard/marketing/studio/page.tsx")), client = stripComments(raw("app/dashboard/marketing/studio/marketing-studio-client.tsx"))
    const center = stripComments(raw("app/dashboard/marketing/studio/components/content-command-center.tsx")), ed = stripComments(raw("app/dashboard/marketing/studio/components/design-studio-editor.tsx"))
    const steps = {
      page: /params\.design|normalizeGalleryRequest\(params\)/.test(page) && /initialGallery \? "command"/.test(page) && /initialGallery=\{initialGallery\}/.test(page),
      // round QZ (lane FD): the mount also carries the empty-state hooks (onNewCampaign, onEmptyChange) — the rule is unchanged: the
      // gallery request is handed to the Command Center
      client: /<ContentCommandCenter initialGallery=\{initialGallery\}[^>]*\/>/.test(client),
      center: /initialGallery=\{designOpen\.gallery/.test(center) && /useState<[^>]*gallery[^>]*>\(initialGallery \?/.test(center),
      editor: /readDesignGalleryRequest\(initialGallery\)/.test(ed) && /loadDesignStudioAction\(galleryRequest\.listingId\)/.test(ed),
    }
    return [Object.values(steps).every(Boolean), steps]
  })

  // ═══ QZ21 · THE LISTING THE GALLERY WAS OPENED FOR — read through the scope, bound on create, refused outside it ═══════
  section("QZ21 · the listing a gallery link carries: read through the actor's listing scope, bound on create, refused outside it")
  {
    const w = await world([LST])
    const A = actor(UA, BA)
    await t("[control] the studio opens with no listing (context listing none) — the door works before any listing is named", async () => {
      const r = await quiet(() => S.loadDesignStudio(A, w.deps)); return [r.ok === true && (r.context?.listing ?? null) === null, r.ok ? null : r.error]
    })
    await t("QZ21 POSITIVE (absent at base) · opened for an in-scope listing, the studio returns THAT listing's facts (read through the listing scope) for the gallery to preview", async () => {
      const r = await quiet(() => S.loadDesignStudio(A, w.deps, { listingId: LST })); return [r.ok === true && r.context?.listing?.id === LST && r.context.listing.address === "12 Pier Road", r.ok ? r.context : r.error]
    })
    await t("QZ21 NEGATIVE · opened for a listing OUTSIDE the actor's scope, for ANOTHER tenant's listing, or for a malformed id, the open is REFUSED by name (fail closed) — never previewed", async () => {
      const rs: any[] = []
      for (const l of [LST_OUT, LST_B, "not-a-uuid"]) rs.push(await quiet(() => S.loadDesignStudio(A, w.deps, { listingId: l })))
      return [rs.every((r: any) => r.ok === false && /not one you can design for/.test(r.error)), rs.map((r: any) => r.ok ? r.context : r.error)]
    })
    const before = (w.db as any).tables.marketing_assets.length, ledger0 = (w.db as any).tables.agent_action_ledger.length
    await t("QZ21 POSITIVE (absent at base) · a design created from a listing's gallery starts BOUND to that listing: the stored document's binding, the row's listing_id and the evidence row all name it", async () => {
      const c = await quiet(() => S.createDesign(A, { templateId: "fp-brochure-trifold-listing", listingId: LST }, w.deps))
      if (!c.ok) return [false, c.error]
      const row = (w.db as any).tables.marketing_assets.find((r: any) => r.id === c.id)
      const ev = (w.db as any).tables.agent_action_ledger.filter((r: any) => JSON.stringify(r).includes(c.id))
      return [row?.metadata?.design?.doc?.bindings?.listingId === LST && row?.listing_id === LST && ev.length > 0 && ev.some((r: any) => JSON.stringify(r).includes(LST)), { binding: row?.metadata?.design?.doc?.bindings, listing_id: row?.listing_id, ev: ev.length }]
    })
    await t("QZ21 NEGATIVE · a create naming an out-of-scope or another tenant's listing is REFUSED before anything is written: no design row and no evidence row of a design that never existed", async () => {
      const n0 = (w.db as any).tables.marketing_assets.length, l0 = (w.db as any).tables.agent_action_ledger.length
      const rs: any[] = []
      for (const l of [LST_OUT, LST_B]) rs.push(await quiet(() => S.createDesign(A, { templateId: "fp-flyer-feature", listingId: l }, w.deps)))
      return [rs.every((r: any) => r.ok === false && /not one you can design for/.test(r.error)) && (w.db as any).tables.marketing_assets.length === n0 && (w.db as any).tables.agent_action_ledger.length === l0 && n0 === before + 1 && l0 > ledger0, rs.map((r: any) => r.ok ? "CREATED" : r.error)]
    })
  }

  // ═══ QZ21 · THE THUMBNAILS: finished pieces in the tenant's brand, never the editor's placeholders ════════════════
  section("QZ21 · every gallery thumbnail is a finished piece in the tenant's brand kit (sample content labeled), never a placeholder")
  {
    const PLACEHOLDER = /Choose a photo|QR: place it|No logo in your brand kit|\[(Listing address|List price|Agent name|Agent bio|Listing description)\]/
    await t("[control] the placeholder finder sees the defect the integrator scored (19–20): the editor-mode thumbnail the gallery used to draw shows 'Choose a photo' and a bracketed field", () => {
      const tpl = T.find((x) => x.id === "fp-flyer-feature")
      const svg = D.pageSvg(tpl.build(), 0, { brand: BRANDS.A, listing: null, images: {}, mode: "editor" }, { pixelWidth: 240 })
      return [PLACEHOLDER.test(svg), svg.match(PLACEHOLDER)?.[0]]
    })
    await t(`QZ21 POSITIVE (absent at base) · every template's thumbnail (${T.length} templates × 3 brands) draws no placeholder; a template with a logo slot draws the brand's logo where the kit has one; a photo slot draws a sample photograph; the listing's own address prints where the piece binds it`, () => {
      const thumb = fn(D, "designGalleryThumbnail")
      const bad: unknown[] = []
      for (const b of ["A", "B", "C"]) for (const tpl of T) {
        const doc = tpl.build(), p0 = doc.pages[0].layers
        const listing = { id: LST, address: "12 Pier Road", city: "Seaview", state: "FL", price: 615000, beds: 3, baths: 2, sqft: 1840 }
        const r = thumb(doc, BRANDS[b], { listing, origin: "https://app.example.test", pixelWidth: 240 })
        const why: string[] = []
        if (PLACEHOLDER.test(r.svg)) why.push(`placeholder ${r.svg.match(PLACEHOLDER)?.[0]}`)
        if (BRANDS[b].logoUrl && p0.some((l: any) => l.kind === "image" && l.role === "logo" && !l.hidden) && !r.svg.includes(BRANDS[b].logoUrl)) why.push("logo missing")
        if (p0.some((l: any) => l.kind === "image" && l.role === "photo" && !l.hidden) && !/app\.example\.test\/(modern-house|professional-real-estate)/.test(r.svg)) why.push("sample photo missing")
        if (p0.some((l: any) => l.kind === "field" && l.field === "listing.address" && !l.hidden) && !r.svg.includes("12 Pier Road")) why.push("listing address missing")
        if (r.sampleListing !== false) why.push("a given listing must not be labeled a sample listing")
        if (why.length) bad.push([tpl.id, b, why])
      }
      return [bad.length === 0, bad.slice(0, 6)]
    })
    await t("QZ21 POSITIVE · with no listing the thumbnail prints the SAMPLE listing and says so (sampleListing: true — the gallery tags it Sample); a non-https origin draws no photograph rather than an unsafe one", () => {
      const thumb = fn(D, "designGalleryThumbnail")
      const tpl = T.find((x) => x.id === "fp-property-sheet")
      const r = thumb(tpl.build(), BRANDS.A, { listing: null, origin: "https://app.example.test", pixelWidth: 240 })
      const insecure = thumb(tpl.build(), BRANDS.A, { listing: null, origin: "http://evil.example", pixelWidth: 240 })
      return [r.sampleListing === true && r.svg.includes(D.DESIGN_GALLERY_SAMPLE.listing.address) && !insecure.svg.includes("evil.example"), { sample: r.sampleListing }]
    })
    await t("QZ21 NEGATIVE · the gallery's own words carry no lane label and are US-spelled: the editor's strings (comments stripped) never render a template's author, and say color / center, never colour / centre", () => {
      const ed = stripComments(raw("app/dashboard/marketing/studio/components/design-studio-editor.tsx"))
      const strings = [...ed.matchAll(/(["'`])((?:\\.|(?!\1).)*?)\1/g)].map((m) => m[2]).concat([...ed.matchAll(/>([^<>{}]+)</g)].map((m) => m[1]))
      const british = strings.filter((s) => /\b(colours?|centres?|coloured)\b/i.test(s))
      return [ed !== "" && !/\$\{t\.author\}|original \(lane/.test(ed) && british.length === 0 && /\bSample\b/.test(ed), { british: british.slice(0, 5) }]
    })

    // THE VIEW ITSELF: the gallery as the studio renders it (designStudioEditorProofSeam.GalleryView → static markup). Every card's
    // SVG is inlined into ONE document, and the templates reuse layer ids ("p1"), so an unscoped url(#c-p1) clips one card's photo
    // by another card's clip path — the render of the seller view lost a cover photo that way (round QZ, lane QT).
    const ids = (html: string) => { const seen = new Map<string, number>(); for (const m of html.matchAll(/ id="([^"]+)"/g)) seen.set(m[1], (seen.get(m[1]) ?? 0) + 1); return [...seen].filter(([, n]) => n > 1).map(([k]) => k) }
    await t("[control] the duplicate-id finder sees the defect: the templates' thumbnails, inlined side by side unscoped, repeat clip-path ids", () => {
      const thumb = fn(D, "designGalleryThumbnail")
      const joined = T.map((tpl) => thumb(tpl.build(), BRANDS.A, { listing: null, origin: "https://app.example.test", pixelWidth: 240 }).svg).join("")
      const dup = ids(joined)
      return [dup.length > 0, dup.slice(0, 4)]
    })
    await t(`QZ21 POSITIVE (absent at base) · the gallery VIEW renders every template once (${T.length}), with no id repeated across its cards, purpose chips that say which is pressed, a listing banner naming the bound listing, and a tag under every card that shows a sample saying what is sample`, async () => {
      const ED = await quiet(() => load("app/dashboard/marketing/studio/components/design-studio-editor.tsx"))
      const GalleryView = ED.designStudioEditorProofSeam?.GalleryView
      if (typeof GalleryView !== "function") return [false, "designStudioEditorProofSeam.GalleryView is absent in this tree"]
      const React = req("react"), { renderToStaticMarkup } = req("react-dom/server")
      ;(globalThis as any).React = React
      ;(globalThis as any).window = { location: { origin: "https://app.example.test" } }
      const listing = { id: LST, address: "12 Pier Road", city: "Seaview", state: "FL", price: 615000, beds: 3, baths: 2, sqft: 1840 }
      const view = (l: unknown, purpose: string | null) => renderToStaticMarkup(React.createElement(GalleryView, { brand: BRANDS.B, listing: l, purpose, onPurpose: () => {}, busy: false, onPick: () => {} })) as string
      let withListing = "", sample = ""
      try { withListing = view(listing, "listing"); sample = view(null, "seller") } finally { delete (globalThis as any).window }
      const cards = (h: string) => [...h.matchAll(/aria-label="Start from ([^"]+)"/g)].length
      const why: unknown[] = []
      for (const [name, h] of [["listing", withListing], ["seller", sample]] as const) {
        if (cards(h) !== T.length) why.push([name, "cards", cards(h)])
        const dup = ids(h); if (dup.length) why.push([name, "repeated ids", dup.slice(0, 4)])
        if ((h.match(/aria-pressed="true"/g) ?? []).length !== 1) why.push([name, "pressed chips"])
      }
      if (!/role="status"[^>]*>[^]*?12 Pier Road, Seaview/.test(withListing)) why.push("the listing banner does not name the bound listing")
      // Round QZ pass 2 (lane FQ2): the tag names EVERY sample the card draws — the listing, market figures, photos — and nothing
      // it does not draw ("SAMPLE LISTING" sat on the newsletter, which prints no listing; its four market labels had no values —
      // reviewer S2). The pin used to count one "Sample listing" per card, which held only while every card claimed the listing
      // whatever it showed. Same assertion, derived per card from the TEMPLATE itself: the sample listing is claimed exactly where
      // a visible listing field sits on the shown page and no listing of the piece's own is bound; figures exactly where a market
      // figure field sits; photos exactly where a visible photo slot sits (https origin, so every slot draws one).
      const expectTag = (tpl: any, ownListing: boolean): string | undefined => {
        const shown = tpl.build().pages[0].layers.filter((l: any) => !l.hidden)
        const parts = [
          !ownListing && shown.some((l: any) => l.kind === "field" && String(l.field).startsWith("listing.")) ? "listing" : null,
          shown.some((l: any) => l.kind === "field" && String(l.field).startsWith("market.") && l.field !== "market.source") ? "figures" : null,
          shown.some((l: any) => l.kind === "image" && l.role !== "logo") ? "photos" : null,
        ].filter((x): x is string => !!x)
        return parts.length ? `Sample ${parts.length === 1 ? parts[0] : `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}`}` : undefined
      }
      const tagOf = (card: string) => card.match(/>(Sample (?:listing|figures|photos)(?:, (?:figures|photos))?(?: and (?:figures|photos))?)</)?.[1]
      const byLabel = new Map(T.map((x) => [x.label, x]))
      let sampleListingTags = 0
      for (const card of sample.split(/(?=<li>)/).slice(1)) {
        const label = card.match(/aria-label="Start from ([^"]+)"/)?.[1]?.replace(/&amp;/g, "&") ?? "", tpl = byLabel.get(label)
        if (!tpl) { why.push(["unknown card", label]); continue }
        const tag = tagOf(card), want = expectTag(tpl, false)
        if (tag !== want) why.push([tpl.id, "no listing", tag, want])
        if (/^Sample listing/.test(tag ?? "")) sampleListingTags++
      }
      if (sampleListingTags === 0) why.push("no card in the no-listing view claims the sample listing (the finder is blind)")
      // with a listing: a piece ABOUT a listing (the type createFrom binds) previews ITS facts and is tagged for its sample photos
      // only; every other piece previews the labeled sample listing — no card shows a listing its design would not carry.
      // Round QZ (lane FD): the tag says what IS sample, so a listing piece with no photo slot on its shown page (the two signs)
      // carries no tag — nothing on it is sample (the thumbnail now reports whether a sample photo was drawn; reviewer B saw the
      // gallery claim sample photos over blank slots). Same rule, made accurate: the photo slot is read from the template itself.
      for (const card of withListing.split(/(?=<li>)/).slice(1)) {
        const label = card.match(/aria-label="Start from ([^"]+)"/)?.[1]?.replace(/&amp;/g, "&") ?? "", tpl = byLabel.get(label)
        if (!tpl) { why.push(["unknown card", label]); continue }
        const about = !!D.DESIGN_ARTIFACT_TYPES[tpl.artifactType]?.listing, tag = tagOf(card)
        if (tag !== expectTag(tpl, about)) why.push([tpl.id, about ? "listing piece" : "other piece", tag, expectTag(tpl, about)])
        if (about && /listing/.test(tag ?? "")) why.push([tpl.id, "a listing piece bound to the listing claims the sample listing"])
        if (!about && card.includes("12 Pier Road")) why.push([tpl.id, "a piece that is not about a listing previews the bound listing"])
      }
      return [why.length === 0, why]
    })
  }

  // ═══ THE BOX'S FIRST PIECE: the Seller Prep Booklet (one vocabulary with the box) ════════════════════════════════════
  section("Z06 / QK · the box's first piece is the Seller Prep Booklet — one key with the box, a legacy design still opens")
  await t("Z06 POSITIVE (absent at base) · the studio's box list IS the box's list (presell-policy BOX_KIT_PIECES, same keys, same order); the booklet has its one template; the retired key is no studio type", () => {
    const box = [...(P.BOX_KIT_PIECES ?? [])]
    return [JSON.stringify([...D.BOX_KIT_DESIGN_TYPES]) === JSON.stringify(box) && box[0] === "seller_prep_booklet" && T.filter((x) => x.artifactType === "seller_prep_booklet").length === 1 && !("pre_listing_presentation" in D.DESIGN_ARTIFACT_TYPES) && !T.some((x) => /pre-listing-presentation/.test(x.id)), { studio: D.BOX_KIT_DESIGN_TYPES, box }]
  })
  await t("Z06 POSITIVE (absent at base) · the booklet prints every explanatory chapter heading the box's printed booklet sets (template-copy PRESENTATION_SECTION_KEYS), plus the prep checklist, what to bring and the resources QR — and no 'meet your agent' or 'filled in together' meeting page", () => {
    const tpl = T.find((x) => x.id === "fp-box-seller-prep-booklet")
    const doc = tpl.build(), words = D.designWords(doc) as string
    const heads = (C.SELLER_SECTIONS as any[]).filter((s) => (C.PRESENTATION_SECTION_KEYS as string[]).includes(s.key)).map((s) => s.heading)
    const missing = heads.filter((h) => !words.includes(h))
    const qr = doc.pages.some((p: any) => p.layers.some((l: any) => l.kind === "qr" && !l.hidden))
    return [heads.length >= 10 && missing.length === 0 && /What to bring to our meeting/.test(words) && /Your prep checklist/.test(words) && qr && !/Meet your agent|filled in together/i.test(words), { missing }]
  })
  await t("Z06 NEGATIVE · the booklet states no figure: no dollar amount and no percentage in its words; [control] the finder sees one in a specimen", () => {
    const FIG = /\$\s?\d|\d\s?%/
    const words = D.designWords(T.find((x) => x.id === "fp-box-seller-prep-booklet").build()) as string
    return [FIG.test("priced at $485,000") && FIG.test("3%") && !FIG.test(words), words.match(FIG)?.[0]]
  })
  {
    const w = await world()
    const A = actor(UA, BA)
    await t("Z06 POSITIVE (absent at base) · a design SAVED under the retired key (pre_listing_presentation) still opens and saves: read back as the Seller Prep Booklet, never refused as a type the studio does not make", async () => {
      const c = await quiet(() => S.createDesign(A, { templateId: "fp-box-seller-prep-booklet" }, w.deps))
      if (!c.ok) return [false, c.error]
      const row = (w.db as any).tables.marketing_assets.find((r: any) => r.id === c.id)
      row.metadata = { ...row.metadata, design: { ...row.metadata.design, doc: { ...row.metadata.design.doc, artifactType: "pre_listing_presentation" } } }
      const r = await quiet(() => S.readDesign(A, c.id, w.deps))
      if (!r.ok) return [false, r.error]
      const s = await quiet(() => S.saveDesign(A, { id: c.id, doc: r.doc, baseRevision: r.revision }, w.deps))
      return [r.doc.artifactType === "seller_prep_booklet" && s.ok === true, { read: r.doc.artifactType, save: s.ok ? "saved" : s.error }]
    })
    await t("[control] Z06 NEGATIVE · a type that never existed is still refused by the save-time rules (the alias reads one retired key, it does not open the door)", () => {
      const doc = { ...T.find((x) => x.id === "fp-flyer-feature").build(), artifactType: "flyer_xyz" }
      const v = D.validateDesignStructure(doc, BRANDS.A)
      return [v.ok === false && v.errors.some((e: string) => /not one the studio makes/.test(e)), v.errors]
    })
  }

  // ═══ Z06 · THE GUIDES AND THE BOOKLET: two chapters to a page, every heading once ══════════════════════════════════════
  section("Z06 · the guides and the booklet set two chapters to a letter page — every chapter heading prints once")
  for (const [tid, secs] of [["fp-seller-guide", C.SELLER_SECTIONS], ["fp-buyer-guide", C.BUYER_SECTIONS], ["fp-box-seller-prep-booklet", (C.SELLER_SECTIONS as any[]).filter((s) => (C.PRESENTATION_SECTION_KEYS as string[]).includes(s.key))]] as const) {
    await t(`Z06 POSITIVE (absent at base) · ${tid}: ${(secs as any[]).length} chapters on ${Math.ceil((secs as any[]).length / 2)} chapter pages (two to a page; an odd last one shares its page with a notes panel), each heading printed exactly once`, () => {
      const doc = T.find((x) => x.id === tid).build()
      const chapterPages = doc.pages.filter((p: any) => p.layers.some((l: any) => l.name === "Chapter field"))
      const heads = (secs as any[]).map((s) => s.heading)
      const counts = heads.map((h) => doc.pages.flatMap((p: any) => p.layers).filter((l: any) => l.kind === "text" && l.name === "Heading" && l.text === h).length)
      const perPage = chapterPages.map((p: any) => p.layers.filter((l: any) => l.name === "Chapter field").length)
      return [chapterPages.length === Math.ceil(heads.length / 2) && counts.every((n) => n === 1) && perPage.slice(0, -1).every((n: number) => n === 2), { pages: chapterPages.length, perPage, counts }]
    })
  }

  // ═══ Z04 / Z06 · PRINT VALIDATION — the whole catalog, the tri-fold's geometry, the exported files ══════════════════
  section("Z04 / Z06 · print validation: every template, three brands; the tri-folds' panels, folds, safe zone, bleed and codes")
  // a template as a user finishes it: each photo chosen (a 2400×1600 original), each code placed, the listing and the readings bound
  const LISTING = { id: LST, address: "12 Pier Road", city: "Seaview", state: "FL", price: 615000, beds: 3, baths: 2, sqft: 1840, zip: "32550" }
  const FACTS = { market: { zip: "32550", asOf: "2026-12-01", source: "Market twin reading (fixture)", figures: { active_listings: "142", new_listings_30d: "38", median_asking_price: "$589,000", avg_days_on_market: "41" } }, issue: { id: "x", label: "December 2026 issue" } }
  const finished = (doc: any) => {
    const d = JSON.parse(JSON.stringify(doc))
    for (const p of d.pages) for (const l of p.layers) {
      if (l.kind === "qr") { l.scanUrl = "https://app.example.test/qr/qt-fold"; l.qrCodeId = "fixture"; l.slug = "qt-fold" }
      if (l.kind === "image" && l.role === "photo") { l.assetRef = { table: "marketing_assets", id: "fixture" }; l.src = `${STORE}/${l.id}.jpg`; l.naturalWidth = 2400; l.naturalHeight = 1600 }
    }
    d.bindings = { ...d.bindings, listingId: LST }
    return d
  }
  await t(`Z06 POSITIVE · every template (${T.length}), finished (photos chosen, codes placed, listing bound), under all three fixture brands passes the save-time structure rules and the print check reports no blocker`, () => {
    const bad: unknown[] = []
    for (const b of ["A", "B", "C"]) for (const tpl of T) {
      // (round QZ pass 2, lane FQ2: the design a user finishes is the one the store CREATES for that kit — createDesign hides the logo
      // slots of a kit with no logo (designWithoutMissingLogo), and the print check now names a SHOWN empty logo slot, which the export
      // always refused. Brand C has no logo, so its finished design starts from that; the assertion — no blocker — is unchanged.)
      const made = typeof D.designWithoutMissingLogo === "function" ? D.designWithoutMissingLogo(tpl.build(), BRANDS[b]) : tpl.build()
      const doc = finished(made), v = D.validateDesignStructure(doc, BRANDS[b]), qa = D.printQaBlockerCount(doc, BRANDS[b], { listing: LISTING, facts: FACTS })
      if (!v.ok || qa !== 0) bad.push([tpl.id, b, v.errors?.[0] ?? null, qa])
    }
    return [bad.length === 0, bad.slice(0, 6)]
  })
  await t("[control] the print check sees a blocker: a word pushed past the trim into the bleed is counted", () => {
    const doc = finished(T.find((x) => x.id === "fp-flyer-feature").build())
    const clean = D.printQaBlockerCount(doc, BRANDS.A, { listing: LISTING, facts: FACTS })
    doc.pages[0].layers.push({ kind: "text", id: "qtbleed", name: "Off the edge", text: "Past the trim", x: -4, y: 300, w: 160, h: 20, fontSize: 12, color: "ink", align: "left" })
    const dirty = D.printQaBlockerCount(doc, BRANDS.A, { listing: LISTING, facts: FACTS })
    return [clean === 0 && dirty > clean, { clean, dirty }]
  })
  const TRIS = T.filter((x) => x.size === "trifold_letter")
  await t(`Z04 POSITIVE · the two tri-folds (${TRIS.map((x) => x.id).join(", ")}) are two-sided letter roll-folds: 792×612 pt trim, a 9 pt bleed, an outside and an inside whose creases mirror; every word, code and the fine print sits inside ONE panel of its side and inside the safe margin`, () => {
    const z = D.DESIGN_SIZES.trifold_letter
    const out: unknown[] = []
    for (const tpl of TRIS) {
      const doc = tpl.build()
      if (doc.pages.length !== 2) out.push([tpl.id, "pages", doc.pages.length])
      doc.pages.forEach((p: any, pi: number) => {
        const folds = D.designFolds("trifold_letter", pi) as number[]
        for (const l of p.layers) {
          if (!["text", "field", "qr", "imprint"].includes(l.kind) || l.hidden) continue
          if (folds.some((f) => l.x < f - 0.5 && l.x + l.w > f + 0.5)) out.push([tpl.id, pi, l.name, "across a fold"])
          if (l.x < z.safe - 0.5 || l.y < z.safe - 0.5 || l.x + l.w > z.width - z.safe + 0.5 || l.y + l.h > z.height - z.safe + 0.5) out.push([tpl.id, pi, l.name, "outside the safe margin"])
        }
      })
    }
    const o = D.designFolds("trifold_letter", 0), i = D.designFolds("trifold_letter", 1)
    return [TRIS.length === 2 && z.width === 792 && z.height === 612 && z.bleed === 9 && o.length === 2 && i.length === 2 && JSON.stringify(o) !== JSON.stringify(i) && Math.abs(o[0] - (792 - i[1])) < 0.01 && out.length === 0, out.slice(0, 6)]
  })
  {
    const w = await world()
    const A = actor(UA, BA)
    await t("Z04 POSITIVE · the listing tri-fold exported through the real doors (create bound to the listing → photos chosen → code placed → PDF and PNG): two PDF pages, each 810×630 pt media (the 792×612 trim plus the 9 pt bleed) with the trim box at the bleed, and a PNG of each side", async () => {
      const c = await quiet(() => S.createDesign(A, { templateId: "fp-brochure-trifold-listing", listingId: LST }, w.deps))
      if (!c.ok) return [false, `create: ${c.error}`]
      const r = await quiet(() => S.readDesign(A, c.id, w.deps)); if (!r.ok) return [false, `read: ${r.error}`]
      const doc = JSON.parse(JSON.stringify(r.doc))
      for (const p of doc.pages) for (const l of p.layers) if (l.kind === "image" && l.role === "photo") l.assetRef = { table: "marketing_assets", id: PHOTO }
      const s = await quiet(() => S.saveDesign(A, { id: c.id, doc, baseRevision: r.revision }, w.deps)); if (!s.ok) return [false, `save: ${s.error}`]
      let rev = s.revision
      for (const [pi, p] of doc.pages.entries()) for (const l of p.layers) if (l.kind === "qr") { const q = await quiet(() => S.placeDesignQr(A, { id: c.id, pageIndex: pi, layerId: l.id, destinationUrl: "https://tidewater.example/listing/12-pier-road" }, w.deps)); if (!q.ok) return [false, `qr: ${q.error}`]; rev = q.revision }
      const pdf = await quiet(() => S.exportDesign(A, { id: c.id, format: "pdf", expectRevision: rev }, w.deps)); if (!pdf.ok) return [false, `pdf: ${pdf.error}`]
      const pd = await pdfLib.PDFDocument.load(pdf.bytes)
      const boxes = pd.getPages().map((pg: any) => { const m = pg.getMediaBox(), tb = pg.getTrimBox(); return [Math.round(m.width), Math.round(m.height), Math.round(tb.x), Math.round(tb.y), Math.round(tb.width), Math.round(tb.height)] })
      const pngs: any[] = []
      for (const pi of [0, 1]) pngs.push(await quiet(() => S.exportDesign(A, { id: c.id, format: "png", pageIndex: pi, expectRevision: rev }, w.deps)))
      const dims = await Promise.all(pngs.map(async (p: any) => (p.ok ? (await sharp(Buffer.from(p.bytes)).metadata()).width : null)))
      return [boxes.length === 2 && boxes.every((b: number[]) => JSON.stringify(b) === JSON.stringify([810, 630, 9, 9, 792, 612])) && pngs.every((p: any) => p.ok) && dims.every((d) => typeof d === "number" && d > 1000), { boxes, dims, png: pngs.map((p: any) => p.ok || p.error) }]
    })
  }
  await t("Z06 POSITIVE · the three file forms: every template's first page draws as SVG (pageSvg, the editor's and the PNG's one drawing) with a viewBox of its size — editable, since every one is a design document of layers", () => {
    const bad = T.filter((tpl) => { const svg = D.pageSvg(tpl.build(), 0, { brand: BRANDS.A, listing: null, images: {}, mode: "export" }, { pixelWidth: 300 }) as string; return !/^<svg[^>]+viewBox=/.test(svg) || !Array.isArray(tpl.build().pages[0].layers) }).map((x) => x.id)
    return [bad.length === 0, bad]
  })
  check("no network request was made by any door (every fetch is refused and counted)", NET.length === 0, NET.slice(0, 3))

  console.log(`\n${passed} passed, ${failed} failed`)
  console.log(failed === 0 ? "WAVE159_QT_PASS" : "WAVE159_QT_FAIL")
  process.exit(failed === 0 ? 0 : 1)
}
main().catch((e) => { console.error(e); console.log("WAVE159_QT_FAIL"); process.exit(1) })
