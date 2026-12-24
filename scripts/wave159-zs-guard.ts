#!/usr/bin/env tsx
/**
 * scripts/wave159-zs-guard.ts — wave 159, round Z, lane ZS. THE ADVANCED DESIGN STUDIO (gate Z03) and the studio part of Z09
 * (asset permissions, approver boundaries, wrong-office refusal). Accountable manager: asset_manager (with campaign_orchestrator),
 * the same as the round-S studio — no new manager key.
 *
 * Drives the REAL functions the editor runs (lib/design-studio/design-document.ts: resize/rotate/snap/group/history/merge/rich text,
 * pageSvg) and the body of every studio session door (lib/design-studio/design-store.ts) end to end on scripts/in-memory-supabase.ts,
 * reading every result back from the stored row, the SVG text, the PDF's own objects (pdf-lib) and the PNG's pixels (sharp).
 *
 * Run:  NODE_OPTIONS=--max-old-space-size=3072 npx tsx scripts/wave159-zs-guard.ts
 * Base: W159ZS_ROOT=<pre-lane tree> … — the same checks against the tree before this lane. Every NEGATIVE below is RED there
 *       (the refusal it proves did not exist, or the function it drives is absent — the check names which).
 *
 * Z09 runs on a two-office tenant with the CANONICAL oversight rule (the store's default assertOverseesAgentWork — no test double)
 * and the CANONICAL approver rule (requireMarketingApprover, the check approveAsset calls).
 *
 * SIMULATED: in-memory database and storage; every network request is counted and refused; the brands, people, listings and photos
 * are invented here (none is a real tenant).
 *
 * The document every check edits is the GUARD'S OWN (fixtureDoc), never a gallery template reached by layer id — the gallery is
 * redesigned freely by other lanes. It enters a design through the real doors (createDesign from any gallery template of the same
 * piece type, then saveDesign), and revision numbers are derived from where it stands, never written as literals.
 */
import { existsSync, readFileSync, statSync } from "node:fs"
import { join } from "node:path"
import { pathToFileURL } from "node:url"
import { registerHooks, createRequire } from "node:module"
import { stripComments, blankStrings } from "./strip-comments"
import { memSupabase, type MemClient } from "./in-memory-supabase"
// PROOF REACH: the modules below are loaded at runtime from W159ZS_ROOT (load()), so the static graph cannot see them; these erased
// type-only imports state the dependency (no runtime effect).
import type {} from "../lib/design-studio/design-document"
import type {} from "../lib/design-studio/design-store"

const ROOT = process.env.W159ZS_ROOT || process.cwd()
let passed = 0, failed = 0
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; console.log(`  ✓ ${name}`) } else { failed++; console.log(`  ✗ ${name}${detail !== undefined ? `\n      ${JSON.stringify(detail)?.slice(0, 700)}` : ""}`) }
}
/** One check whose body may throw (a function absent at base throws): a throw is a FAILED check that says why. */
async function t(name: string, body: () => Promise<boolean | [boolean, unknown]> | boolean | [boolean, unknown]) {
  try { const r = await body(); if (Array.isArray(r)) check(name, r[0], r[1]); else check(name, r) } catch (e) { check(name, false, `could not run: ${(e as Error)?.message ?? e}`) }
}
const section = (s: string) => console.log(`\n═══ ${s} ═══`)
const raw = (f: string) => { const p = join(ROOT, f); return existsSync(p) ? readFileSync(p, "utf8") : "" }
const codeKeepStrings = (f: string) => stripComments(raw(f))
const code = (f: string) => blankStrings(stripComments(raw(f)))

// ── seams (installed BEFORE any app module loads) ─────────────────────────────────────────────────────────────────────────
const G = globalThis as any
G.__ZS = { net: [] as string[] }
const BY_SPEC: Record<string, string> = {
  "server-only": "export {}",
  "next/cache": "export function revalidatePath(){}; export function revalidateTag(){}; export function unstable_noStore(){}",
}
globalThis.fetch = (async (url: unknown) => { G.__ZS.net.push(String(url).slice(0, 80)); throw new Error("network refused by the proof") }) as typeof fetch
function aliasPath(rel: string): string | null {
  for (const c of [rel, `${rel}.ts`, `${rel}.tsx`, `${rel}/index.ts`]) { const p = join(ROOT, c); if (existsSync(p) && !statSync(p).isDirectory()) return p }
  return null
}
registerHooks({
  resolve(spec: string, ctx: any, next: any) {
    if (BY_SPEC[spec] !== undefined) return { url: `data:text/javascript,${encodeURIComponent(BY_SPEC[spec])}`, shortCircuit: true }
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
const req = createRequire(join(process.cwd(), "package.json"))
const sharp = req("sharp")
const pdfLib = req("pdf-lib")
let D: any = null, S: any = null, AA: any = null
async function modules() {
  if (!D) { D = await load("lib/design-studio/design-document.ts"); S = await load("lib/design-studio/design-store.ts"); AA = await load("lib/kernel/approval-authority.ts") }
  return { D, S, AA }
}
const fn = (o: any, name: string) => { if (typeof o?.[name] !== "function") throw new Error(`${name} is absent in this tree`); return o[name] }
const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v))
const close = (a: number, b: number, eps = 1e-6) => Math.abs(a - b) <= eps
const boxIs = (b: any, x: number, y: number, w: number, h: number) => close(b.x, x) && close(b.y, y) && close(b.w, w) && close(b.h, h)

// ── fixtures (invented) ───────────────────────────────────────────────────────────────────────────────────────────────────
const id = (p: string, n: number) => `${p}${String(n).padStart(7, "0")}-0000-4000-8000-000000001595`
const BA = id("a", 1), BB = id("b", 1)
const LA1 = id("c", 1), LA2 = id("c", 2), LB1 = id("c", 3)
const U_OWN = id("1", 1), U_BRK1 = id("1", 2), U_AG1 = id("1", 3), U_AG2 = id("1", 4), U_OWNB = id("1", 5), U_AGB = id("1", 6)
const AG1 = id("2", 3), AG2 = id("2", 4), AGB = id("2", 6), AG_BRK1 = id("2", 2)
const PHOTO1 = id("5", 1), PHOTO2 = id("5", 2), LST = id("4", 1)
const STORE = "https://store.fixture.test"
const BRAND = { brokerageName: "Tidewater Lane Realty LLC", displayName: "Tidewater Lane Homes", agentName: "Rowan Pike", phone: "(555) 013-4400", website: "tidewater.example", tagline: "Shoreline homes, plainly shown", licenseLine: "License # SA-0077112 (FL)", brokerageLicenseLine: "Brokerage License # BK-5566778 (FL)", primary: "#123d5a", secondary: "#d8c08a", accent: "#2e8a7a", logoUrl: `${STORE}/a/logo.png`, fairHousing: "Equal Housing Opportunity.", fontFamily: null }
const scene = (sky: string, ground: string) => Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="2400" height="1800" viewBox="0 0 400 300"><rect width="400" height="300" fill="${sky}"/><rect y="210" width="400" height="90" fill="${ground}"/><rect x="135" y="150" width="130" height="80" fill="#e8e0cf"/></svg>`)
const actor = (userId: string, brokerageId: string, userType = "agent") => ({ userId, brokerageId, userType, agentId: null })
const hexRgb = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16))
const near = (a: number[], b: number[], tol = 40) => a.every((v, i) => Math.abs(v - b[i]) <= tol)
async function pixel(png: Uint8Array, x: number, y: number): Promise<number[]> {
  const { data, info } = await sharp(Buffer.from(png)).raw().toBuffer({ resolveWithObject: true })
  const i = (Math.round(y) * info.width + Math.round(x)) * info.channels
  return [data[i], data[i + 1], data[i + 2]]
}

/** A TWO-OFFICE tenant (Harbor = office 1, Summit = office 2) and an unrelated tenant — the shape the canonical oversight and
 *  approver rules read (users.location_id, agents, locations, the owner's tenant-wide leadership membership). */
async function world() {
  const usr = (uid: string, b: string, t: string, location_id: string | null = null) => ({ id: uid, brokerage_id: b, user_type: t, platform_role: null, location_id, team_id: null, email: `seat-${uid.slice(-2)}@example.test`, first_name: "Seat", last_name: uid.slice(-2), deleted_at: null })
  const ag = (aid: string, uid: string, b: string, location_id: string | null) => ({ id: aid, user_id: uid, brokerage_id: b, team_id: null, location_id, is_active: true })
  const files: Record<string, Uint8Array> = {
    [`${STORE}/a/photo1.jpg`]: new Uint8Array(await sharp(scene("#6fb3d8", "#5a8a4a")).jpeg({ quality: 88 }).toBuffer()),
    [`${STORE}/a/photo2.jpg`]: new Uint8Array(await sharp(scene("#f08a3c", "#7a5a3a")).jpeg({ quality: 88 }).toBuffer()),
    [`${STORE}/a/logo.png`]: new Uint8Array(await sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="600" height="200"><rect width="600" height="200" fill="#ffffff"/><path d="M40 150 L100 50 L160 150 Z" fill="#123d5a"/></svg>`)).png().toBuffer()),
  }
  const own = { source: "tenant_upload", attribution: "Photo taken by the agent (fixture)" }
  const img = (idv: string, u: string, url: string) => ({ id: idv, brokerage_id: BA, agent_user_id: u, visibility_scope: "agent", asset_type: "image", asset_name: "Fixture photo", asset_url: url, thumbnail_url: null, rights: own, generation_model: null, metadata: {}, approval_status: "approved" })
  const db = memSupabase({
    brokerages: [{ id: BA, plan_tier: "multi_location", name: "Tidewater" }, { id: BB, plan_tier: "multi_location", name: "Elsewhere" }],
    locations: [{ id: LA1, brokerage_id: BA, status: "active", name: "Harbor" }, { id: LA2, brokerage_id: BA, status: "active", name: "Summit" }, { id: LB1, brokerage_id: BB, status: "active", name: "Bayview" }],
    teams: [],
    users: [usr(U_OWN, BA, "broker_owner"), usr(U_BRK1, BA, "broker", LA1), usr(U_AG1, BA, "agent", LA1), usr(U_AG2, BA, "agent", LA2), usr(U_OWNB, BB, "broker_owner"), usr(U_AGB, BB, "agent", LB1)],
    organization_members: [
      { id: id("9", 1), brokerage_id: BA, user_id: U_OWN, scope_kind: "tenant", location_id: null, team_id: null, access_level: "leadership", revoked_at: null, permissions: {} },
      { id: id("9", 2), brokerage_id: BB, user_id: U_OWNB, scope_kind: "tenant", location_id: null, team_id: null, access_level: "leadership", revoked_at: null, permissions: {} },
    ],
    agents: [ag(AG1, U_AG1, BA, LA1), ag(AG2, U_AG2, BA, LA2), ag(AG_BRK1, U_BRK1, BA, LA1), ag(AGB, U_AGB, BB, LB1)],
    team_members: [], user_role_assignments: [], transaction_coordinators: [], transaction_assignments: [], transactions: [], contacts: [], brokerage_settings: [],
    marketing_assets: [img(PHOTO1, U_AG1, `${STORE}/a/photo1.jpg`), img(PHOTO2, U_AG2, `${STORE}/a/photo2.jpg`)],
    listings: [{ id: LST, brokerage_id: BA, address: "9 Gull Point", city: "Seaview", state: "FL", list_price: 742000, bedrooms: 3, bathrooms: 2, sqft: 1910, deleted_at: null }],
    listing_media: [], qr_codes: [{ id: id("6", 1), slug: "tdw-flyer", brokerage_id: BA, is_active: true }], agent_action_ledger: [],
  }, { uuidIds: true })
  const stored: Array<{ path: string }> = []
  // No `oversees` here: the store's DEFAULT (lib/auth/agent-work-oversight.ts assertOverseesAgentWork) decides every crossing.
  const deps = (over: Record<string, unknown> = {}) => ({
    client: db as any,
    now: new Date("2026-12-07T19:00:00Z"),
    brand: async () => ({ ...BRAND }),
    fetchImage: async (u: string) => files[u] ?? null,
    host: async (_s: unknown, path: string) => { stored.push({ path }); return `docref://documents/${path}` },
    mintQr: async () => ({ status: "placed", qrCodeId: id("6", 1), slug: "tdw-flyer", scanUrl: "https://app.example.test/qr/tdw-flyer" }),
    listingScope: async (_svc: unknown, a: any) => ({ ok: true, apply: (q: any) => q.eq("brokerage_id", a.brokerageId) }),
    ...over,
  })
  return { db, deps, stored }
}
// ── THE GUARD'S OWN DOCUMENT ─────────────────────────────────────────────────────────────────────────────────────────────────
// Every check runs on THIS document, never on a gallery template. The gallery is redesigned freely (lane ZT, later gallery lanes),
// and a proof that reaches into a template by layer id breaks the day the template improves — while proving nothing about the
// editor. It is a letter flyer laid out as the round-S feature flyer was (the layout these checks' coordinates were written
// against), with the ids the checks name. Nothing about it is taken from a template except, by KIND, the disclaimer set the studio
// itself prints on a flyer's imprint. It enters a design through the real doors (fixtureDesign below).
const FIX_TYPE = "flyer"
/** A gallery template of the fixture's piece type and page size — chosen by TYPE, so any letter flyer serves. */
function fixtureTemplate(D: any): any {
  const tpl = (D.DESIGN_TEMPLATES as any[]).find((t) => t.artifactType === FIX_TYPE && t.size === "letter")
  if (!tpl) throw new Error(`no gallery template makes a letter ${FIX_TYPE}`)
  return tpl
}
function fixtureDoc(D: any): any {
  const base = fixtureTemplate(D).build()
  const imprint = base.pages[0].layers.find((l: any) => l.kind === "imprint")
  if (!imprint) throw new Error("the gallery's flyer has no compliance imprint to take the disclaimer set from")
  const fld = (idv: string, name: string, field: string, x: number, y: number, w: number, h: number, fontSize: number, color: string, more: Record<string, unknown> = {}) => ({ kind: "field", id: idv, name, field, x, y, w, h, fontSize, color, align: "left", ...more })
  return {
    ...base, title: "Guard flyer", bindings: { listingId: null },
    pages: [{ id: "zsp1", name: "Front", background: "white", layers: [
      { kind: "image", id: "p1", name: "Hero photo", role: "photo", assetRef: null, src: null, x: 0, y: 0, w: 612, h: 400, fit: "cover", zoom: 1, focusX: 0.5, focusY: 0.5, mask: "rect", alt: "Hero photo" },
      { kind: "shape", id: "s2", name: "Brand band", shape: "band", x: 0, y: 330, w: 612, h: 120, fill: "brand:primary" },
      { kind: "text", id: "t3", name: "Section label", text: "Now available", x: 36, y: 372, w: 300, h: 15.4, fontSize: 11, color: "white", align: "left", bold: true, caps: true },
      fld("f4", "Address", "listing.address", 36, 392, 540, 34, 26, "white", { bold: true }),
      fld("f5", "City", "listing.city_state", 36, 462, 300, 20, 13, "muted"),
      fld("f6", "Price", "listing.price", 376, 456, 200, 32, 24, "brand:primary", { align: "right", bold: true }),
      fld("f8", "Beds", "listing.beds", 64, 503, 110, 18, 12, "ink"),
      fld("fa", "Baths", "listing.baths", 214, 503, 110, 18, 12, "ink"),
      fld("fc", "Square feet", "listing.sqft", 364, 503, 140, 18, 12, "ink"),
      { kind: "text", id: "te", name: "Description", text: "Describe what makes this home worth a visit — the light, the layout, the street. Keep it to what a buyer can see and verify.", x: 36, y: 548, w: 330, h: 96, fontSize: 11, color: "ink", align: "left", lineHeight: 1.4 },
      fld("ff", "Agent name", "agent.name", 390, 548, 186, 16, 13.5, "brand:primary", { bold: true }),
      fld("fi", "Phone", "agent.phone", 407, 583, 169, 13, 10, "ink"),
      { kind: "qr", id: "ql", name: "QR code", x: 486, y: 642, w: 72, h: 72, destinationUrl: null, scanUrl: null, qrCodeId: null, slug: null },
      { kind: "image", id: "lm", name: "Brand logo", role: "logo", assetRef: null, src: "brand:logo", x: 36, y: 652, w: 140, h: 48, fit: "contain", alt: "Brand logo" },
      { kind: "imprint", id: "mn", name: "Compliance imprint", locked: true, disclaimers: [...imprint.disclaimers], x: 18, y: 740.2, w: 576, h: 33.8, fontSize: 6.5, color: "ink" },
    ] }],
  }
}
/** A design holding the guard's own document, through the REAL doors the editor uses: created from a gallery template of the same
 *  piece type (a design keeps its piece type), then the guard's document saved over it by saveDesign — and read back. */
async function fixtureDesign(S: any, D: any, A: any, deps: any, mutate?: (d: any) => void): Promise<any> {
  const c = await S.createDesign(A, { templateId: fixtureTemplate(D).id }, deps)
  if (!c.ok) return c
  const r = await S.readDesign(A, c.id, deps)
  const doc = fixtureDoc(D); mutate?.(doc)
  const s = await S.saveDesign(A, { id: c.id, doc, baseRevision: r.revision }, deps)
  if (!s.ok) throw new Error(`the save refused the guard's own document: ${s.error}`)
  const back = await S.readDesign(A, c.id, deps)
  return { ok: back.ok, id: c.id, revision: back.revision, doc: back.doc }
}
const rowOf = (db: MemClient, idv: string) => db.tables.marketing_assets.find((r: any) => r.id === idv) as any
const designUpdates = (db: MemClient) => db.writes.filter((w) => w.table === "marketing_assets" && w.op === "update" && w.matched > 0).length
const ledger = (db: MemClient) => ((db.tables.agent_action_ledger ?? []) as any[]).map((r) => String(r.action))

// ═══ §M DIRECT MANIPULATION — the editor's own arithmetic ════════════════════════════════════════════════════════════════
async function sectionManipulation() {
  section("M · Z03 direct manipulation: 8-handle resize with aspect lock, rotate, nudge, snap with guides and spacing hints, align")
  const { D } = await modules()
  const box = { x: 100, y: 100, w: 200, h: 100 }
  await t("Z03 POSITIVE · the SE handle dragged to (350, 240) gives exactly {100,100,250,140} — the opposite corner stays put", () => { const r = fn(D, "resizeBox")(box, 0, "se", { x: 350, y: 240 }); return [boxIs(r, 100, 100, 250, 140), r] })
  await t("Z03 POSITIVE · the NW handle with the aspect locked scales 2:1 and anchors the SE corner at (300, 200)", () => { const r = fn(D, "resizeBox")(box, 0, "nw", { x: 50, y: 90 }, { lockAspect: true }); return [boxIs(r, 50, 75, 250, 125) && close(r.w / r.h, 2), r] })
  await t("Z03 POSITIVE · an edge handle from the centre (Alt) grows both sides: E to x=330 → {70,100,260,100}", () => { const r = fn(D, "resizeBox")(box, 0, "e", { x: 330, y: 150 }, { fromCenter: true }); return [boxIs(r, 70, 100, 260, 100), r] })
  await t("Z03 POSITIVE · on a box turned 90°, the corner opposite the dragged handle stays at the same PAGE point", () => {
    const r = fn(D, "resizeBox")(box, 90, "se", { x: 120, y: 420 })
    // the top-left corner computed HERE, independently of the module, so the proof does not grade the module with itself
    const nw = (q: { x: number; y: number; w: number; h: number }, deg: number) => { const t0 = (deg * Math.PI) / 180, cx = q.x + q.w / 2, cy = q.y + q.h / 2, dx = -q.w / 2, dy = -q.h / 2; return { x: cx + dx * Math.cos(t0) - dy * Math.sin(t0), y: cy + dx * Math.sin(t0) + dy * Math.cos(t0) } }
    const a = nw(box, 90), b = nw(r, 90)
    return [close(a.x, b.x, 1e-6) && close(a.y, b.y, 1e-6) && r.w > box.w, { a, b, r }]
  })
  await t("Z03 POSITIVE · all eight handles exist and a box never collapses below its minimum", () => { const hs = ["nw", "n", "ne", "e", "se", "s", "sw", "w"]; const rs = hs.map((h) => fn(D, "resizeBox")(box, 0, h, { x: 200, y: 150 })); return [rs.every((r: any) => r.w >= 4 && r.h >= 4), rs] })
  await t("Z03 POSITIVE · rotate handle: a quarter sweep is 90°, Shift steps to 15°, and 44° settles on 45°", () => {
    const c = { x: 0, y: 0 }, r = fn(D, "rotateByPointer")
    const a = r(c, { x: 10, y: 0 }, { x: 0, y: 10 }, 0), b = r(c, { x: 10, y: 0 }, { x: 10, y: 3 }, 0, { step: true }), s44 = r(c, { x: 10, y: 0 }, { x: Math.cos((44 * Math.PI) / 180) * 10, y: Math.sin((44 * Math.PI) / 180) * 10 }, 0)
    return [a === 90 && b === 15 && s44 === 45, { a, b, s44 }]
  })
  const doc = fixtureDoc(D)
  const pg = () => doc.pages[0]
  await t("Z03 POSITIVE · arrow nudge moves 1 pt, Shift+arrow 10 pt", () => {
    const n = fn(D, "nudgeLayers"), l0 = pg().layers.find((l: any) => l.id === "f6")
    const a = n(doc, 0, ["f6"], "ArrowRight", false).pages[0].layers.find((l: any) => l.id === "f6"), b = n(doc, 0, ["f6"], "ArrowUp", true).pages[0].layers.find((l: any) => l.id === "f6")
    return [a.x === l0.x + 1 && a.y === l0.y && b.y === l0.y - 10 && b.x === l0.x, { a: [a.x, a.y], b: [b.x, b.y], l0: [l0.x, l0.y] }]
  })
  await t("Z03 POSITIVE · a multi-selection resized as one: every member maps with the box, and type scales with it when asked", () => {
    const tr = fn(D, "transformLayers")(doc, 0, ["f8", "fa"], { x: 64, y: 500, w: 260, h: 21 }, { x: 64, y: 500, w: 520, h: 42 }, { scaleText: true })
    const f8 = tr.pages[0].layers.find((l: any) => l.id === "f8"), f8o = pg().layers.find((l: any) => l.id === "f8")
    return [close(f8.w, f8o.w * 2) && close(f8.h, f8o.h * 2) && close(f8.fontSize, Math.round(f8o.fontSize * 2 * 10) / 10), { f8: [f8.x, f8.y, f8.w, f8.h, f8.fontSize], was: f8o.fontSize }]
  })
  const size = D.DESIGN_SIZES.letter
  await t("Z03 POSITIVE · snap: a box 3 pt from the page edge lands ON it and reports a page guide; near the centre it reports the centre guide", () => {
    const a = fn(D, "snapBox")({ x: 3, y: 300, w: 100, h: 40 }, [], size), b = fn(D, "snapBox")({ x: 254, y: 300, w: 100, h: 40 }, [], size)
    return [a.x === 0 && a.guides.some((g: any) => g.axis === "x" && g.at === 0) && close(b.x, 256) && b.guides.some((g: any) => g.axis === "x" && close(g.at, 306)), { a, b }]
  })
  await t("Z03 [control] · snap with no target in reach moves NOTHING and draws no guide (the same at base)", () => { const a = fn(D, "snapBox")({ x: 150, y: 300, w: 37, h: 23 }, [], size); return [a.x === 150 && a.y === 300 && a.guides.length === 0, a] })
  await t("Z03 POSITIVE · EQUAL SPACING: a box dropped between two neighbours centres between them and reports both 50 pt gaps (spacing hints)", () => {
    const r = fn(D, "snapBox")({ x: 148, y: 300, w: 100, h: 40 }, [{ x: 0, y: 300, w: 100, h: 40 }, { x: 300, y: 300, w: 100, h: 40 }], size)
    return [r.x === 150 && Array.isArray(r.gaps) && r.gaps.length === 2 && r.gaps.every((g: any) => g.size === 50), r]
  })
  await t("Z03 POSITIVE · align left lines the selection up on its own left edge; distribute evens the gaps (first and last stay)", () => {
    const al = fn(D, "alignLayers")(doc, 0, ["f8", "fa", "fc"], "left").pages[0].layers
    const left = Math.min(...["f8", "fa", "fc"].map((i) => pg().layers.find((l: any) => l.id === i).x))
    const moved = { ...doc, pages: [{ ...pg(), layers: pg().layers.map((l: any) => (l.id === "fa" ? { ...l, x: 120 } : l)) }, ...doc.pages.slice(1)] }
    const ds = fn(D, "distributeLayers")(moved, 0, ["f8", "fa", "fc"], "x").pages[0].layers
    const x = (ls: any[], i: string) => ls.find((l) => l.id === i)
    const g1 = x(ds, "fa").x - (x(ds, "f8").x + x(ds, "f8").w), g2 = x(ds, "fc").x - (x(ds, "fa").x + x(ds, "fa").w)
    return [["f8", "fa", "fc"].every((i) => x(al, i).x === left) && close(g1, g2, 1e-6) && x(ds, "f8").x === x(pg().layers, "f8").x, { g1, g2 }]
  })
  await t("Z03 POSITIVE · page align is ONE rule (alignToPage): an upright layer lands exactly where it always did, a TURNED one by the box it covers", () => {
    const ap = fn(D, "alignToPage"), up = { x: 101, y: 203, w: 120, h: 40 }
    const L = ap(up, size, "left"), C = ap(up, size, "center"), B = ap(up, size, "bottom")
    const turned = { x: 200, y: 300, w: 200, h: 40, rotation: 90 }, T = ap(turned, size, "left"), bT = D.layerBounds(T)
    const lone = fn(D, "alignLayers")(doc, 0, ["f6"], "right").pages[0].layers.find((l: any) => l.id === "f6")
    return [L.x === size.safe && L.y === up.y && C.x === (size.width - up.w) / 2 && B.y === size.height - size.safe - up.h && close(bT.x, size.safe, 1e-6) && T.w === 200 && T.rotation === 90 && close(D.layerBounds(lone).x + D.layerBounds(lone).w, size.width - size.safe, 1e-6),
      { L: L.x, C: C.x, B: B.y, turnedCovers: bT, lone: [lone.x, lone.w] }]
  })
}

// ═══ §L LAYER TREE ════════════════════════════════════════════════════════════════════════════════════════════════════════
async function sectionLayers() {
  section("L · Z03 layer tree: rename, drag reorder, hide/show, lock/unlock, group/ungroup")
  const { D } = await modules()
  const doc = fixtureDoc(D)
  const ids = (d: any) => d.pages[0].layers.map((l: any) => l.id)
  let g: any = null
  await t("Z03 POSITIVE · grouping three layers makes ONE contiguous run at the topmost member's place, named, with a group id", () => {
    g = fn(D, "groupLayers")(doc, 0, ["f8", "fa", "fc"], "Home facts")
    const L = g.doc.pages[0].layers, at = ["f8", "fa", "fc"].map((i) => L.findIndex((l: any) => l.id === i))
    return [g.ok && at[1] === at[0] + 1 && at[2] === at[1] + 1 && L.filter((l: any) => l.groupId === g.groupId).length === 3 && g.doc.pages[0].groups.some((x: any) => x.id === g.groupId && x.name === "Home facts"), at]
  })
  await t("Z03 NEGATIVE · the compliance imprint can never join a group (refused in plain words; nothing changes)", () => { const r = fn(D, "groupLayers")(doc, 0, ["f8", "mn"]); return [r.ok === false && /imprint/i.test(r.error), r] })
  await t("Z03 POSITIVE · selecting one member selects its whole group; ungroup keeps every member exactly where it was", () => {
    const sel = fn(D, "expandToGroups")(g.doc.pages[0], ["fa"])
    const un = fn(D, "ungroupLayers")(g.doc, 0, g.groupId)
    const same = ["f8", "fa", "fc"].every((i) => { const a = g.doc.pages[0].layers.find((l: any) => l.id === i), b = un.pages[0].layers.find((l: any) => l.id === i); return a.x === b.x && a.y === b.y && !b.groupId })
    return [sel.length === 3 && same && !(un.pages[0].groups ?? []).length, sel]
  })
  await t("Z03 POSITIVE · rename a layer and a group (the tree's double-click)", () => {
    const a = fn(D, "renameLayer")(g.doc, 0, "t3", "Kicker line"), b = fn(D, "renameLayer")(g.doc, 0, g.groupId, "Facts row")
    return a.pages[0].layers.find((l: any) => l.id === "t3").name === "Kicker line" && b.pages[0].groups.find((x: any) => x.id === g.groupId).name === "Facts row"
  })
  await t("Z03 POSITIVE · drag-reorder moves a group as one block to the back", () => { const m = fn(D, "moveLayersTo")(g.doc, 0, ["f8", "fa", "fc"], 0); return [ids(m).slice(0, 3).join() === "f8,fa,fc", ids(m).slice(0, 4)] })
  await t("Z03 POSITIVE · hide/show and lock/unlock toggle and clear; the imprint can be neither hidden nor unlocked", () => {
    const tg = fn(D, "toggleLayerFlag")
    const h = tg(doc, 0, "t3", "hidden"), hh = tg(h, 0, "t3", "hidden"), lk = tg(doc, 0, "t3", "locked"), imp = tg(doc, 0, "mn", "hidden")
    return h.pages[0].layers.find((l: any) => l.id === "t3").hidden === true && !("hidden" in hh.pages[0].layers.find((l: any) => l.id === "t3")) && lk.pages[0].layers.find((l: any) => l.id === "t3").locked === true && !imp.pages[0].layers.find((l: any) => l.id === "mn").hidden
  })
  await t("Z03 POSITIVE · duplicating a whole group returns a NEW group; delete never removes the imprint", () => {
    const dup = fn(D, "duplicateLayers")(g.doc, 0, ["f8", "fa", "fc"])
    const gs = new Set(dup.doc.pages[0].layers.filter((l: any) => dup.ids.includes(l.id)).map((l: any) => l.groupId))
    const del = fn(D, "removeLayer")(doc, 0, ["mn", "t3"])
    return [dup.ids.length === 3 && gs.size === 1 && ![...gs].includes(g.groupId) && ids(del).includes("mn") && !ids(del).includes("t3"), { gs: [...gs] }]
  })
  await t("Z03 POSITIVE · delete is ONE op (removeLayer): one id as before, the whole selection too, and a group cut to one member dissolves", () => {
    const one = fn(D, "removeLayer")(doc, 0, "t3"), cut = fn(D, "removeLayer")(g.doc, 0, ["f8", "fa"]), p2 = cut.pages[0]
    const fc = p2.layers.find((l: any) => l.id === "fc")
    return [!ids(one).includes("t3") && ids(one).length === ids(doc).length - 1 && !!fc && !fc.groupId && !(p2.groups ?? []).some((x: any) => x.id === g.groupId), { left: ids(one).length, fc: fc?.groupId ?? null, groups: p2.groups ?? null }]
  })
  await t("Z03 POSITIVE · a grouped, renamed, reordered design still passes the save's structure rules", () => { const v = D.validateDesignStructure(fn(D, "moveLayersTo")(g.doc, 0, ["f8", "fa", "fc"], 3), BRAND); return [v.ok, v.errors] })
}

// ═══ §T INLINE RICH TEXT ══════════════════════════════════════════════════════════════════════════════════════════════════
async function sectionText() {
  section("T · Z03 inline rich text: per-run bold, italic, size, colour, letter-spacing; line height; alignment; text-fit warnings")
  const { D } = await modules()
  const doc = fixtureDoc(D)
  const te = doc.pages[0].layers.find((l: any) => l.id === "te")
  te.text = "Wake to water light in every room. A four-bedroom coastal modern."
  const at = te.text.indexOf("four-bedroom")
  let styled: any = null
  await t("Z03 POSITIVE · styling a RANGE makes runs: the chosen words bold, in the brand primary, wider; the rest untouched", () => {
    styled = fn(D, "styleTextRange")(te, at, at + "four-bedroom".length, { bold: true, color: "brand:primary", tracking: 120 })
    const runs = fn(D, "textRunsOf")(styled)
    const hit = runs.find((r: any) => r.text === "four-bedroom")
    return [runs.map((r: any) => r.text).join("") === te.text && !!hit && hit.bold === true && hit.color === "brand:primary" && hit.tracking === 120 && runs.filter((r: any) => r.bold).length === 1, runs]
  })
  await t("Z03 POSITIVE · typing inside the bold run keeps its style (retextRuns); the words change, the styles follow them", () => {
    const next = te.text.replace("four-bedroom", "four-bedroom airy")
    const rt = fn(D, "retextRuns")(styled, next)
    const runs = fn(D, "textRunsOf")(rt)
    return [rt.text === next && runs.some((r: any) => r.bold && /four-bedroom/.test(r.text)), runs]
  })
  await t("Z03 POSITIVE · the layout measures each run at its own size and tracking; segments never overlap and keep the space between runs", () => {
    const lines = fn(D, "layoutRichText")(styled)
    const segs = lines.flatMap((l: any) => l.segments)
    const ok = lines.every((l: any) => l.segments.every((s: any, i: number, a: any[]) => i === 0 || close(s.x, a[i - 1].x + a[i - 1].width, 1e-6)))
    return [ok && segs.some((s: any) => s.bold && s.text.includes("four")) && lines.map((l: any) => l.text).join(" ").includes("A four-bedroom"), lines.map((l: any) => l.segments.map((s: any) => [s.text, Math.round(s.x)]))]
  })
  await t("Z03 POSITIVE · the page SVG draws the bold run as its own <text> with the brand colour and the letter-spacing", () => {
    const d2 = clone(doc); d2.pages[0].layers = d2.pages[0].layers.map((l: any) => (l.id === "te" ? styled : l))
    const svg = D.pageSvg(d2, 0, { brand: BRAND, listing: null, images: {}, mode: "export" })
    return [new RegExp(`<text[^>]*fill="${BRAND.primary}"[^>]*stroke="${BRAND.primary}"[^>]*letter-spacing="[0-9.]+"[^>]*>four-bedroom</text>`).test(svg), svg.slice(svg.indexOf("four-bedroom") - 300, svg.indexOf("four-bedroom") + 20)]
  })
  await t("Z03 NEGATIVE · words that overflow their box are FLAGGED by the text-fit check (with the height they need), never silently clipped", () => {
    const long = { ...te, text: "Long words ".repeat(60), runs: undefined, h: 30 }
    const f = fn(D, "textFit")(long), fit = fn(D, "fitTextToBox")(long)
    return [f.fits === false && f.over > 0 && fn(D, "textFit")(fit).fits === true && fit.fontSize < long.fontSize, { f, fitted: fit.fontSize }]
  })
  await t("Z03 POSITIVE · line height and alignment are honoured (centre puts the line's middle on the box's middle)", () => {
    const c = { ...styled, align: "center", lineHeight: 1.6 }
    const ls = fn(D, "layoutRichText")(c)
    const mid = ls[0].segments[0].x + ls[0].width / 2
    return [close(mid, c.x + c.w / 2, 1e-6) && (ls.length < 2 || close(ls[1].baseline - ls[0].baseline, Math.max(...ls[0].segments.map((s: any) => s.size)) * 1.6, 1e-6)), { mid, want: c.x + c.w / 2 }]
  })
}

// ═══ §H HISTORY ═══════════════════════════════════════════════════════════════════════════════════════════════════════════
async function sectionHistory() {
  section("H · Z03 undo/redo with coalesced drags")
  const { D } = await modules()
  await t("Z03 POSITIVE · a drag (60 pointer moves, one gesture key, window ∞) is ONE undo step; undo returns the start, redo the end", () => {
    const push = fn(D, "historyPush"), undo = fn(D, "historyUndo"), redo = fn(D, "historyRedo")
    let h = fn(D, "historyInit")(), cur = 0
    for (let i = 1; i <= 60; i++) { h = push(h, cur, "drag:f6:1", 1000 + i * 16, Infinity); cur = i }
    const u = undo(h, cur), r = u ? redo(u.h, u.doc) : null
    return [h.past.length === 1 && u?.doc === 0 && r?.doc === 60, { past: h.past.length, u: u?.doc, r: r?.doc }]
  })
  await t("Z03 POSITIVE · typing in one box coalesces inside the window; a pause or another box starts a new step", () => {
    const push = fn(D, "historyPush")
    let h = fn(D, "historyInit")()
    h = push(h, "a", "text:te", 0); h = push(h, "ab", "text:te", 400); h = push(h, "abc", "text:te", 2000); h = push(h, "abcd", "text:t3", 2100)
    return [h.past.length === 3, h.past]
  })
  await t("Z03 NEGATIVE · a new edit after undo clears redo (no ghost future); the stack is capped at HISTORY_MAX", () => {
    const push = fn(D, "historyPush"), undo = fn(D, "historyUndo")
    let h = fn(D, "historyInit")()
    for (let i = 0; i < D.HISTORY_MAX + 25; i++) h = push(h, i, null, i)
    const u = undo(h, 999)!
    const h2 = push(u.h, u.doc, null, 5000)
    return [h.past.length === D.HISTORY_MAX && u.h.future.length === 1 && h2.future.length === 0, { cap: h.past.length }]
  })
}

/** A design with every round-Z drawing feature on it: an ellipse-masked photo, a rotated + faded + multiply-blended star, a
 *  linear and a radial gradient in the brand's colours, and a styled run. Placed below the imprint, clear of it. */
function featureDoc(D: any, base: any) {
  const d = clone(base)
  const p = d.pages[0]
  const photo = p.layers.find((l: any) => l.id === "p1")
  photo.assetRef = { table: "marketing_assets", id: PHOTO1 }; photo.mask = "ellipse"; photo.focusX = 0.5; photo.focusY = 0.4
  const probes = [
    { kind: "shape", id: "zsstar", name: "Star probe", shape: "star", points: 5, inner: 0.45, x: 440, y: 150, w: 100, h: 100, fill: "brand:accent", rotation: 18, opacity: 0.8, blend: "multiply" },
    { kind: "shape", id: "zsgrad", name: "Linear probe", shape: "rect", x: 190, y: 655, w: 280, h: 40, fill: null, gradient: { type: "linear", angle: 0, stops: [{ at: 0, color: "brand:primary" }, { at: 1, color: "white" }] } },
    { kind: "shape", id: "zsrad", name: "Radial probe", shape: "ellipse", x: 440, y: 270, w: 80, h: 50, fill: null, gradient: { type: "radial", cx: 0.5, cy: 0.5, r: 1, stops: [{ at: 0, color: "brand:accent" }, { at: 1, color: "brand:primary", opacity: 0.4 }] } },
  ]
  const imp = p.layers.findIndex((l: any) => l.kind === "imprint")
  p.layers.splice(imp, 0, ...probes)
  const kicker = p.layers.find((l: any) => l.id === "t3")
  const styled = D.styleTextRange ? D.styleTextRange(kicker, 0, 3, { bold: true, color: "brand:accent" }) : kicker
  p.layers = p.layers.map((l: any) => (l.id === "t3" ? styled : l))
  return d
}

// ═══ §I IMAGES, SHAPES, GRADIENTS — identical in pageSvg and the PDF ═════════════════════════════════════════════════════
async function sectionDrawing() {
  section("I · Z03 crop and mask, gradients with brand stops, vector shapes, opacity and blend — in the SVG AND in the PDF/PNG (RENDERED)")
  const { D, S } = await modules()
  const w = await world()
  const A = actor(U_AG1, BA)
  const c = await fixtureDesign(S, D, A, w.deps())
  const r = await S.readDesign(A, c.id, w.deps())
  const doc = featureDoc(D, r.doc)
  doc.bindings = { ...(doc.bindings ?? {}), listingId: LST }
  const svg = D.pageSvg(doc, 0, { brand: BRAND, listing: null, images: { p1: { href: `${STORE}/a/photo1.jpg`, width: 2400, height: 1800 } }, mode: "export" })
  await t("Z03 POSITIVE · SVG: the photo is clipped to its ELLIPSE frame (a path, not the rectangle)", () => [/<clipPath id="c-p1"><path d="M [^"]+C [^"]+"\/><\/clipPath>/.test(svg), svg.slice(svg.indexOf('clipPath id="c-p1"'), svg.indexOf('clipPath id="c-p1"') + 120)])
  await t("Z03 POSITIVE · SVG: linear and radial gradients carry the BRAND's colours as their stops", () => [new RegExp(`<linearGradient id="g-zsgrad"[^>]*><stop offset="0" stop-color="${BRAND.primary}"/>`).test(svg) && new RegExp(`<radialGradient id="g-zsrad"[^>]*><stop offset="0" stop-color="${BRAND.accent}"/>`).test(svg), svg.match(/<(linear|radial)Gradient[^>]*>.{0,140}/g)])
  await t("Z03 POSITIVE · SVG: the star turns 18° about its own centre, fades to 0.8 and multiplies", () => [/<g transform="rotate\(18 490 200\)" style="mix-blend-mode:multiply"><path[^>]*fill-opacity="0\.8"/.test(svg), svg.match(/<g transform="rotate[^>]*>.{0,100}/)?.[0]])
  await t("Z03 NEGATIVE · a gradient with one stop, or a stop colour that is not a brand colour or #rrggbb, is REFUSED at save", () => {
    const bad = clone(doc); bad.pages[0].layers.find((l: any) => l.id === "zsgrad").gradient = { type: "linear", angle: 0, stops: [{ at: 0, color: "url(javascript:1)" }] }
    const v = D.validateDesignStructure(bad, BRAND)
    return [v.ok === false && v.errors.some((e: string) => /gradient/i.test(e)), v.errors.slice(0, 3)]
  })
  await t("Z03 NEGATIVE · an unknown blend mode is never drawn (the SVG falls back to normal; nothing reaches the markup)", () => {
    const d2 = clone(doc); d2.pages[0].layers.find((l: any) => l.id === "zsstar").blend = "url(#x)"
    const s = D.pageSvg(d2, 0, { brand: BRAND, listing: null, images: {}, mode: "export" })
    return [!/mix-blend-mode:url/.test(s) && /rotate\(18 490 200\)/.test(s), s.match(/<g transform="rotate[^>]*>/)?.[0]]
  })
  const s1 = await S.saveDesign(A, { id: c.id, doc, baseRevision: r.revision }, w.deps())
  await t("Z03 POSITIVE · the design with every drawing feature passes the save (structure rules + the server's facts)", () => [s1.ok === true, s1])
  if (!s1.ok) return
  // a print export needs the bound listing (above) and a placed code: placed from the minter, as the editor does
  const placeQr = async (designId: string, d: any) => { const q = d.pages[0].layers.find((l: any) => l.kind === "qr"); return S.placeDesignQr(A, { id: designId, pageIndex: 0, layerId: q.id, destinationUrl: "https://tidewater.example/9-gull-point" }, w.deps()) }
  const q1 = await placeQr(c.id, s1.doc)
  const pdf = await S.exportDesign(A, { id: c.id, format: "pdf", expectRevision: q1.revision }, w.deps())
  const png = await S.exportDesign(A, { id: c.id, format: "png", expectRevision: q1.revision }, w.deps())
  const pdfFacts = async (bytes: Uint8Array) => {
    const pd = await pdfLib.PDFDocument.load(bytes)
    const res = pd.getPage(0).node.Resources()
    const dict = (n: string) => res?.lookup(pdfLib.PDFName.of(n))
    const sh = dict("Shading"), gs = dict("ExtGState")
    const types = sh ? sh.keys().map((k: any) => Number(String(sh.lookup(k).lookup(pdfLib.PDFName.of("ShadingType"))))) : []
    const bms = new Set<string>(), alphas: number[] = []
    for (const k of gs?.keys() ?? []) { const e = gs.lookup(k); const bm = e.lookup(pdfLib.PDFName.of("BM")); if (bm) bms.add(String(bm)); const ca = e.lookup(pdfLib.PDFName.of("ca")); if (ca) alphas.push(Number(String(ca))) }
    return { types, bms: [...bms], alphas }
  }
  await t("Z03 POSITIVE · PDF: an axial (type 2) and a radial (type 3) shading, a /Multiply blend state and the 0.8 fill alpha are in the page's own resources", async () => {
    if (!pdf.ok) return [false, pdf]
    const f = await pdfFacts(pdf.bytes)
    return [f.types.includes(2) && f.types.includes(3) && f.bms.includes("/Multiply") && f.alphas.some((a) => close(a, 0.8, 1e-3)), f]
  })
  await t("POSITIVE CONTROL · the same finder reports NO shading and NO blend on the plain fixture's PDF", async () => {
    // the SAME design without the round-Z features: the same photo in a rectangle, the same listing and code
    const c2 = await fixtureDesign(S, D, A, w.deps())
    const plain = clone((await S.readDesign(A, c2.id, w.deps())).doc)
    plain.bindings = { ...(plain.bindings ?? {}), listingId: LST }
    plain.pages[0].layers.find((l: any) => l.id === "p1").assetRef = { table: "marketing_assets", id: PHOTO1 }
    const sp = await S.saveDesign(A, { id: c2.id, doc: plain, baseRevision: c2.revision }, w.deps())
    if (!sp.ok) return [false, sp]
    const q2 = await placeQr(c2.id, sp.doc)
    const p2 = await S.exportDesign(A, { id: c2.id, format: "pdf", expectRevision: q2.revision }, w.deps())
    if (!p2.ok) return [false, p2]
    const f = await pdfFacts(p2.bytes)
    return [f.types.length === 0 && f.bms.length === 0, f]
  })
  await t("Z03 POSITIVE · PNG pixels: the linear gradient runs from the brand primary (left) to white (right)", async () => {
    if (!png.ok) return [false, png]
    const k = 1275 / 612
    const left = await pixel(png.bytes, 193 * k, 675 * k), right = await pixel(png.bytes, 467 * k, 675 * k)
    return [near(left, hexRgb(BRAND.primary), 30) && near(right, [255, 255, 255], 30), { left, right }]
  })
  await t("Z03 POSITIVE · PNG pixels: the ellipse frame hides the photo's corner (the rectangle would show the sky there)", async () => {
    if (!png.ok) return [false, png]
    const k = 1275 / 612
    const corner = await pixel(png.bytes, 6 * k, 6 * k), middle = await pixel(png.bytes, 306 * k, 120 * k)
    return [!near(corner, hexRgb("#6fb3d8"), 35) && near(middle, hexRgb("#6fb3d8"), 45), { corner, middle }]
  })
}

// ═══ §C CONFLICT, MERGE, VERSIONS, APPROVAL ═══════════════════════════════════════════════════════════════════════════════
async function sectionConflict() {
  section("C · Z03 autosave conflict: the second tab is REFUSED with a merge/reload choice; named versions save/list/restore/compare; approval kept")
  const { D, S, AA } = await modules()
  const w = await world()
  const A = actor(U_AG1, BA)
  const c = await fixtureDesign(S, D, A, w.deps())
  const r1 = await S.readDesign(A, c.id, w.deps())
  const R = Number(r1.revision) // where both tabs start
  const tabA = clone(r1.doc), tabB = clone(r1.doc)
  tabA.pages[0].layers.find((l: any) => l.id === "f6").x += 20
  tabB.pages[0].layers.find((l: any) => l.id === "te").text = "Saved first, from the other tab."
  const sB = await S.saveDesign(A, { id: c.id, doc: tabB, baseRevision: r1.revision }, w.deps())
  const before = JSON.stringify(rowOf(w.db, c.id)), writes = designUpdates(w.db)
  const sA = await S.saveDesign(A, { id: c.id, doc: tabA, baseRevision: r1.revision }, w.deps())
  await t("Z03 POSITIVE · the first tab's save lands (the next revision, R+1)", () => [sB.ok === true && sB.revision === R + 1, { sB, R }])
  await t("Z03 NEGATIVE · RACE: the second tab's save from the same revision is REFUSED as a conflict that hands back the WINNING save (revision + document) for merge/reload — and writes nothing", () =>
    [sA.ok === false && sA.conflict === true && sA.current?.revision === R + 1 && sA.current?.doc?.pages?.[0]?.layers?.find((l: any) => l.id === "te")?.text === "Saved first, from the other tab." && JSON.stringify(rowOf(w.db, c.id)) === before && designUpdates(w.db) === writes, { ok: sA.ok, conflict: sA.conflict, current: sA.current ? { revision: sA.current.revision } : null }])
  let merged: any = null
  await t("Z03 POSITIVE · MERGE: both edits survive the three-way merge with no conflict, and the merge saves as the next revision (R+2) with its record", async () => {
    const m = fn(D, "mergeDesignDocuments")(r1.doc, tabA, sA.current.doc)
    merged = await S.saveDesign(A, { id: c.id, doc: m.doc, baseRevision: R + 1, merge: { mode: "merge", startedFrom: R, theirsRevision: R + 1, conflicts: 0, choseMine: 0 } }, w.deps())
    const row = rowOf(w.db, c.id).metadata.design
    const L = row.doc.pages[0].layers
    return [m.clean && merged.ok && merged.revision === R + 2 && L.find((l: any) => l.id === "f6").x === tabA.pages[0].layers.find((l: any) => l.id === "f6").x && L.find((l: any) => l.id === "te").text === "Saved first, from the other tab." && row.last_merge?.mode === "merge" && row.last_merge?.theirs_revision === R + 1, { merged, last: row.last_merge }]
  })
  await t("Z03 POSITIVE · the merge is evidenced in the action ledger (law 5)", () => [ledger(w.db).includes("marketing.design.merge_save"), ledger(w.db)])
  await t("Z03 NEGATIVE · a merge built on a revision that has since moved is refused as a merge conflict and writes nothing", async () => {
    const b4 = JSON.stringify(rowOf(w.db, c.id))
    const r = await S.saveDesign(A, { id: c.id, doc: tabA, baseRevision: R + 2, merge: { mode: "merge", startedFrom: R, theirsRevision: R + 1, conflicts: 0, choseMine: 0 } }, w.deps())
    return [r.ok === false && r.conflict === true && new RegExp(`This merge was built on revision ${R + 1}\\b`).test(r.error) && JSON.stringify(rowOf(w.db, c.id)) === b4, r]
  })
  await t("Z03 POSITIVE · a property BOTH tabs changed is a named conflict the person chooses; the default keeps what is already saved", () => {
    const base = r1.doc, mine = clone(base), theirs = clone(base)
    mine.pages[0].layers.find((l: any) => l.id === "f6").y += 10; theirs.pages[0].layers.find((l: any) => l.id === "f6").y += 30
    const dflt = fn(D, "mergeDesignDocuments")(base, mine, theirs), pickMine = fn(D, "mergeDesignDocuments")(base, mine, theirs, () => "mine")
    const y = (d: any) => d.pages[0].layers.find((l: any) => l.id === "f6").y
    return [dflt.conflicts.length === 1 && /position/.test(dflt.conflicts[0].label) && y(dflt.doc) === y(theirs) && y(pickMine.doc) === y(mine), dflt.conflicts]
  })
  await t("Z03 POSITIVE · KEEP MINE: the other tab's saved document is kept as a version FIRST, in the same write (nothing saved is lost)", async () => {
    const cur = await S.readDesign(A, c.id, w.deps())
    const other = clone(cur.doc); other.pages[0].layers.find((l: any) => l.id === "t3").text = "OTHER TAB WORDS"
    const so = await S.saveDesign(A, { id: c.id, doc: other, baseRevision: cur.revision }, w.deps())
    const mine = clone(cur.doc); mine.pages[0].layers.find((l: any) => l.id === "t3").text = "MY WORDS WIN"
    const k = await S.saveDesign(A, { id: c.id, doc: mine, baseRevision: so.revision, merge: { mode: "keep_mine", startedFrom: cur.revision, theirsRevision: so.revision, conflicts: 1, choseMine: 1 } }, w.deps())
    const d = rowOf(w.db, c.id).metadata.design
    const snap = (d.versions ?? []).find((v: any) => v.n === k.snapshot)
    return [k.ok && typeof k.snapshot === "number" && snap?.auto === true && snap.doc.pages[0].layers.find((l: any) => l.id === "t3").text === "OTHER TAB WORDS" && d.doc.pages[0].layers.find((l: any) => l.id === "t3").text === "MY WORDS WIN" && d.last_merge?.mode === "keep_mine", { k, snap: snap ? { n: snap.n, name: snap.name } : null }]
  })
  // named versions
  const v1 = await S.saveDesignVersion(A, { id: c.id, name: "Proof for the seller" }, w.deps())
  const atV1 = await S.readDesign(A, c.id, w.deps())
  const edited = clone(atV1.doc); edited.pages[0].layers.find((l: any) => l.id === "te").text = "Edited after the proof."
  const sE = await S.saveDesign(A, { id: c.id, doc: edited, baseRevision: atV1.revision }, w.deps())
  await t("Z03 POSITIVE · NAMED VERSIONS: save one, list it (name, revision, by you), read it back", async () => {
    const r = await S.readDesign(A, c.id, w.deps())
    const listed = (r.versions ?? []).find((x: any) => x.n === v1.n)
    const rv = await S.readDesignVersion(A, { id: c.id, n: v1.n }, w.deps())
    return [v1.ok && !!listed && listed.name === "Proof for the seller" && rv.ok && rv.name === "Proof for the seller", { listed, v1 }]
  })
  await t("Z03 POSITIVE · COMPARE: the version against the current design, in plain words", async () => {
    const rv = await S.readDesignVersion(A, { id: c.id, n: v1.n }, w.deps())
    const lines = fn(D, "diffDesignDocuments")(rv.doc, (await S.readDesign(A, c.id, w.deps())).doc)
    return [lines.some((l: string) => /re-worded/.test(l)) && lines.every((l: string) => !/[a-z]+_[a-z]+/.test(l)), lines]
  })
  let restored: any = null
  await t("Z03 POSITIVE · RESTORE: the version becomes the current design as a NEW revision; what it replaced is kept as a version first; evidenced", async () => {
    restored = await fn(S, "restoreDesignVersion")(A, { id: c.id, n: v1.n, baseRevision: sE.revision }, w.deps())
    const d = rowOf(w.db, c.id).metadata.design
    const snap = (d.versions ?? []).find((v: any) => v.n === restored.snapshot)
    return [restored.ok && restored.revision === sE.revision + 1 && D.designDigest(d.doc) === D.designDigest(atV1.doc) && snap?.doc?.pages?.[0]?.layers?.find((l: any) => l.id === "te")?.text === "Edited after the proof." && d.restored_from?.n === v1.n && ledger(w.db).includes("marketing.design.version_restore"), { restored, snapName: snap?.name }]
  })
  await t("Z03 NEGATIVE · a restore from a stale revision is refused with the current revision handed back, and writes nothing", async () => {
    const b4 = JSON.stringify(rowOf(w.db, c.id))
    const r = await fn(S, "restoreDesignVersion")(A, { id: c.id, n: v1.n, baseRevision: R }, w.deps())
    return [r.ok === false && r.conflict === true && r.current?.revision === restored?.revision && JSON.stringify(rowOf(w.db, c.id)) === b4, r]
  })
  // approval workflow kept: request → (approve stamp, as approveAsset writes it) → a restore RE-OPENS it
  await t("Z03 POSITIVE · APPROVAL kept: request approval of the saved revision; approve it (the approver's own check); a later restore RE-OPENS it", async () => {
    const rq = await S.requestDesignApproval(A, { id: c.id }, w.deps())
    const own = await AA.requireMarketingApprover({ brokerageId: BA, approverUserId: U_OWN, approverUserType: "broker_owner", table: "marketing_assets", id: c.id, authority: "content_brand", client: w.db })
    const row = rowOf(w.db, c.id)
    // the approve door's stamp (app/actions/marketing-studio.ts approveAsset): the version approved + its scope — SIMULATED write
    row.metadata = { ...row.metadata, approval: { fingerprint: AA.marketingAssetFingerprint(row), scope_key: AA.marketingScopeKey(own.scope), approved_by: U_OWN, approved_at: "2026-12-07T19:00:00.000Z", authority: "content_brand" } }
    row.approval_status = "approved"
    const heldBefore = AA.marketingApprovalReopened(row, BA)
    const cur = await S.readDesign(A, c.id, w.deps())
    const back = await fn(S, "restoreDesignVersion")(A, { id: c.id, n: restored.snapshot, baseRevision: cur.revision }, w.deps())
    const after = AA.marketingApprovalReopened(rowOf(w.db, c.id), BA)
    return [rq.ok && own.ok && heldBefore.reopened === false && back.ok && after.reopened === true, { rq, own: own.ok ? own.decision.basis : own, heldBefore, after }]
  })
}

// ═══ §B BRAND, DATA, QR ══════════════════════════════════════════════════════════════════════════════════════════════════
async function sectionBrandData() {
  section("B · Z03 brand kit from tenant records, QR from the ONE minter, verified fields held when unverified, the market chart from a DATED SERIES")
  const { D, S } = await modules()
  const w = await world()
  const A = actor(U_AG1, BA)
  const c = await fixtureDesign(S, D, A, w.deps())
  const r = await S.readDesign(A, c.id, w.deps())
  await t("Z03 POSITIVE · the brand kit the editor shows is the tenant's record (name, colours, License lines), read by the store", () => [r.ok && r.brand?.primary === BRAND.primary && r.brand?.licenseLine === BRAND.licenseLine && r.brand?.displayName === BRAND.displayName, r.brand])
  await t("Z03 POSITIVE · applying the brand kit turns every literal colour (gradient stops and styled runs too) into the brand's tokens", () => {
    const d = featureDoc(D, r.doc); d.pages[0].layers.find((l: any) => l.id === "zsgrad").gradient.stops[1].color = "#ff00ff"
    const k = D.applyBrandKit(d)
    const stops = k.pages[0].layers.find((l: any) => l.id === "zsgrad").gradient.stops.map((s: any) => s.color)
    return [stops.every((s: string) => /^brand:|^ink$|^white$/.test(s)), stops]
  })
  const qrl = r.doc.pages[0].layers.find((l: any) => l.kind === "qr")
  await t("Z03 POSITIVE · a QR code is placed from the minter onto the saved design (a new revision with its scan URL)", async () => { const q = await S.placeDesignQr(A, { id: c.id, pageIndex: 0, layerId: qrl.id, destinationUrl: "https://tidewater.example/9-gull-point" }, w.deps()); return [q.ok && /\/qr\/tdw-flyer$/.test(q.scanUrl), q] })
  const store = code("lib/design-studio/design-store.ts"), storeS = codeKeepStrings("lib/design-studio/design-store.ts")
  await t("Z03 POSITIVE · the store's default minter is the canonical one (resolveArtifactQrSlot in lib/marketing/tracked-qr) and nothing in the studio writes qr_codes itself", () => {
    const studio = ["lib/design-studio/design-store.ts", "lib/design-studio/design-document.ts", "app/dashboard/marketing/studio/components/design-studio-editor.tsx"].map((f) => codeKeepStrings(f)).join("\n")
    return [/resolveArtifactQrSlot/.test(store) && /"@\/lib\/marketing\/tracked-qr"/.test(storeS) && !/\.from\("qr_codes"\)\s*\.(insert|upsert|update)/.test(studio), null]
  })
  await t("POSITIVE CONTROL · the qr_codes writer finder catches a specimen write", () => /\.from\("qr_codes"\)\s*\.(insert|upsert|update)/.test(`svc.from("qr_codes").insert({ slug })`))
  await t("Z03 [kept] · an UNVERIFIED market field is HELD on export (nothing invented) and shown as its label in the editor (round-S behaviour, unchanged)", () => {
    const d = clone(r.doc); const f = d.pages[0].layers.find((l: any) => l.id === "f5"); f.field = "market.median_asking_price"
    const exp = D.pageSvg(d, 0, { brand: BRAND, listing: null, images: {}, mode: "export", facts: null })
    const ed = D.pageSvg(d, 0, { brand: BRAND, listing: null, images: {}, mode: "editor", facts: null })
    return [D.DESIGN_SOURCED_FIELDS.has("market.median_asking_price") && !/\$[0-9]/.test(exp.slice(exp.indexOf('data-imprint') - 2000, exp.indexOf('data-imprint'))) && ed.includes(`[${D.DESIGN_FIELDS["market.median_asking_price"]}]`), null]
  })
  const ed = codeKeepStrings("app/dashboard/marketing/studio/components/design-studio-editor.tsx")
  await t("Z03 POSITIVE · the editor shows each data field's SOURCE and read time, and marks a field it cannot verify as held", () => [/Listing record/.test(ed) && /Brand kit/.test(ed) && /read at export/i.test(ed) && /held/i.test(ed), null])
  // ── Z03 (wave 159, lane MD) — THE MARKET CHART, drawn only from a DATED SERIES. The pin that stood here ("MARKET CHART is HELD: no
  // chart layer kind exists (no dated-series data contract), and the editor says so instead of drawing one") recorded the ABSENCE
  // of the contract. The contract now exists (lib/design-studio/design-document.ts marketSeriesVerdict, run by the chart before a
  // bar is composed), so the pin moved to the RULE — every reading dated and sourced, refused before render — and the old held state
  // is kept below as a REGRESSION CONTROL that must now fail. Dates are relative to the clock where a fixed day would rot.
  const DAY = 86_400_000, iso = (ms: number) => new Date(ms).toISOString().slice(0, 10)
  const FUTURE = iso(Date.now() + 40 * DAY)
  const RS = "RentCast listing statistics (your stored readings)", MLS = "market_data (mls)"
  const pt = (asOf: unknown, value: unknown, source: unknown = RS, sourceLabel?: string) => ({ asOf, value, source, ...(sourceLabel ? { sourceLabel } : {}) })
  const SERIES = { zip: "32571", label: "Average days on market (listings)", unit: "days", points: [pt("2026-08-01", 41), pt("2026-09-01", 38), pt("2026-10-01", 33), pt("2026-11-01", 29)] }
  const withPts = (points: unknown[], over: Record<string, unknown> = {}) => ({ ...SERIES, points, ...over })
  const chartLayer = { kind: "field", id: "zschart", name: "Market chart", field: "market.chart", x: 190, y: 648, w: 280, h: 88, fontSize: 9, color: "ink", align: "left" }
  const drawn = (series: unknown): any[] => D.expandDesignLayers([chartLayer], BRAND, null, { marketSeries: series }, true)
  const bars = (ls: any[]) => ls.filter((l) => l.kind === "shape" && /^zschart\.bar-\d+$/.test(l.id))
  const words = (ls: any[]) => ls.filter((l) => l.kind === "text").map((l) => String(l.text))
  const HELD_LINE = String(D.MARKET_CHART_HELD_LINE ?? "(absent)")
  const refusedBy = (series: unknown, re: RegExp) => { const v = D.marketSeriesVerdict(series, new Date()); return v.ok === false && v.refused.some((r: string) => re.test(r)) && bars(drawn(series)).length === 0 && words(drawn(series)).includes(HELD_LINE) }
  await t("Z03 POSITIVE CONTROL · the bar finder sees the bars a clean series draws and the held-line finder sees the held line an empty one prints (neither reader is vacuous)", () => [bars(drawn(SERIES)).length > 0 && bars(drawn(null)).length === 0 && words(drawn(null)).includes(HELD_LINE), { bars: bars(drawn(SERIES)).length, held: words(drawn(null)) }])
  await t("Z03 POSITIVE · MARKET CHART (RED AT BASE): a dated, sourced series DRAWS — one bar per reading scaled to the largest, its value above and its as-of month under each bar, the source line with the readings' dates at the foot", () => {
    const ls = drawn(SERIES), b = bars(ls), w = words(ls)
    const ratio = b.length === 4 ? b[3].h / b[0].h : 0
    return [b.length === 4 && Math.abs(ratio - 29 / 41) < 0.02 && b.every((x: any, i: number) => i === 0 || x.h < b[i - 1].h) && ["Aug 2026", "Sep 2026", "Oct 2026", "Nov 2026", "41 days", "29 days"].every((x) => w.includes(x))
      && w.includes(`Source: ${RS}, ZIP 32571, readings dated 2026-08-01 to 2026-11-01.`) && w.includes("AVERAGE DAYS ON MARKET (LISTINGS)") === false && w.includes("Average days on market (listings)"), { ratio, w }]
  })
  await t("Z03 NEGATIVE · a reading with NO as-of date is REFUSED BEFORE RENDER: no bar is composed, the held line prints, and the verdict names the reading", () => [refusedBy(withPts([pt("2026-08-01", 41), pt("", 38), pt("2026-10-01", 33)]), /reading 2 has no as-of date/) && refusedBy(withPts([pt("2026-08-01", 41), { value: 38, source: RS }]), /reading 2 has no as-of date/), D.marketSeriesVerdict(withPts([pt("2026-08-01", 41), pt("", 38)]))])
  await t("Z03 NEGATIVE · a FUTURE-dated reading is REFUSED BEFORE RENDER (and so is one dated after the day the series was read)", () => [refusedBy(withPts([pt("2026-08-01", 41), pt(FUTURE, 38)]), /cannot come from the future/) && refusedBy(withPts([pt("2026-08-01", 41), pt("2026-09-01", 38)], { readAt: "2026-08-15" }), /after the day the series was read \(2026-08-15\)/), D.marketSeriesVerdict(withPts([pt("2026-08-01", 41), pt(FUTURE, 38)]))])
  const mixed = withPts([pt("2026-08-01", 41), pt("2026-09-01", 38, MLS), pt("2026-10-01", 33), pt("2026-11-01", 29, MLS)])
  const labeled = withPts([pt("2026-08-01", 41, RS, "A"), pt("2026-09-01", 38, MLS, "B"), pt("2026-10-01", 33, RS, "A"), pt("2026-11-01", 29, MLS, "B")])
  await t("Z03 NEGATIVE · MIXED SOURCES with no labels are REFUSED BEFORE RENDER; the same readings LABELED draw, each bar carrying its label and the foot naming every source", () => {
    const ls = drawn(labeled), w = words(ls)
    return [refusedBy(mixed, /mixes 2 sources .* carry no source label/) && bars(ls).length === 4 && w.filter((x) => x === "A").length === 2 && w.filter((x) => x === "B").length === 2 && w.includes(`Sources: A = ${RS}; B = ${MLS}. ZIP 32571, readings dated 2026-08-01 to 2026-11-01.`)
      && refusedBy(withPts([pt("2026-08-01", 41, RS, "A"), pt("2026-09-01", 38, MLS, "A")]), /name more than one source/), { mixed: D.marketSeriesVerdict(mixed), w }]
  })
  await t("Z03 NEGATIVE · the contract refuses what is not a dated series: a day that is not on the calendar, days out of order or repeated, one reading, a reading with no value, a reading with no source", () => [
    refusedBy(withPts([pt("2026-02-30", 41), pt("2026-03-01", 38)]), /not a calendar day/) && refusedBy(withPts([pt("2026-09-01", 41), pt("2026-08-01", 38)]), /not after the reading before it/) && refusedBy(withPts([pt("2026-09-01", 41), pt("2026-09-01", 38)]), /not after the reading before it/)
      && refusedBy(withPts([pt("2026-09-01", 41)]), /at least 2 dated readings/) && refusedBy(withPts([pt("2026-08-01", 41), pt("2026-09-01", Number.NaN)]), /reading 2 has no value/) && refusedBy(withPts([pt("2026-08-01", 41), pt("2026-09-01", 38, " ")]), /reading 2 names no source/), null])
  // THE STORE, DRIVEN: the listing's ZIP, this tenant's stored readings (and another tenant's for the SAME ZIP, which must not appear)
  w.db.tables.listings.find((l: any) => l.id === LST)!.zip = "32571"
  const md = (b: string, day: string, dom: number, src = "rentcast") => ({ id: `md-${b.slice(-2)}-${day}`, brokerage_id: b, zip_code: "32571", data_date: day, source_type: src, avg_days_on_market: dom })
  w.db.tables.market_data = [md(BA, "2026-09-01", 38), md(BA, "2026-08-01", 41), md(BA, "2026-10-01", 33), md(BB, "2026-10-15", 99), md(BB, "2026-11-01", 97)]
  const withChart = (d: any) => { d.bindings = { ...(d.bindings ?? {}), listingId: LST }; d.pages[0].layers.find((l: any) => l.id === "p1").assetRef = { table: "marketing_assets", id: PHOTO1 }; d.pages[0].layers.push({ ...chartLayer }) }
  const cc = await fixtureDesign(S, D, A, w.deps(), withChart)
  const rc = cc.ok ? await S.readDesign(A, cc.id, w.deps()) : cc
  await t("Z03 POSITIVE · THE STORE binds the bound listing ZIP's STORED readings as the chart's series — this tenant's rows only, oldest first, each with its own day and source; another tenant's readings for the same ZIP never reach the chart", () => {
    const ms = rc?.preview?.marketSeries
    return [!!ms && ms.points.map((p: any) => `${p.asOf}=${p.value}`).join() === "2026-08-01=41,2026-09-01=38,2026-10-01=33" && ms.points.every((p: any) => p.source === RS) && ms.zip === "32571" && D.marketSeriesVerdict(ms).ok === true, rc?.preview ?? rc]
  })
  const exportChart = async () => {
    const r0 = await S.readDesign(A, cc.id, w.deps())
    const q = r0.doc.pages[0].layers.find((l: any) => l.kind === "qr")
    const placed = await S.placeDesignQr(A, { id: cc.id, pageIndex: 0, layerId: q.id, destinationUrl: "https://tidewater.example/9-gull-point" }, w.deps())
    return S.exportDesign(A, { id: cc.id, format: "pdf", expectRevision: placed.revision }, w.deps())
  }
  const clean = await exportChart()
  w.db.tables.market_data.push(md(BA, "2026-11-01", 29, "mls"))
  const dirty = await exportChart()
  await t("Z03 NEGATIVE · THE EXPORT holds a chart whose stored readings MIX sources with no labels and TELLS the person why; with one source it carries no chart warning", () => [
    clean?.ok === true && !clean.warnings.some((x: string) => /market chart/i.test(x)) && dirty?.ok === true && dirty.warnings.some((x: string) => /The market chart is held and draws nothing: .*mixes 2 sources/.test(x)),
    { clean: clean?.ok ? clean.warnings : clean, dirty: dirty?.ok ? dirty.warnings : dirty }])
  // the readings table refuses (RLS-shaped, 42501) while every other table answers as before
  const refuser = memSupabase({}, { refuse: { market_data: "SIMULATED: permission denied" } })
  const refusingDb = new Proxy(w.db as any, { get: (target, k) => (k === "from" ? (tb: string) => (tb === "market_data" ? refuser.from(tb) : target.from(tb)) : target[k]) })
  const exportVia = async (client: any) => {
    const r0 = await S.readDesign(A, cc.id, w.deps())
    const q = r0.doc.pages[0].layers.find((l: any) => l.kind === "qr")
    const placed = await S.placeDesignQr(A, { id: cc.id, pageIndex: 0, layerId: q.id, destinationUrl: "https://tidewater.example/9-gull-point" }, w.deps())
    return S.exportDesign(A, { id: cc.id, format: "pdf", expectRevision: placed.revision }, w.deps({ client }))
  }
  const refusedRead = await exportVia(refusingDb)
  await t("Z03 NEGATIVE · an UNREADABLE readings table fails CLOSED: the chart draws nothing and the export says the readings could not be read", () => [refusedRead?.ok === true && refusedRead.warnings.some((x: string) => /market chart is held .*could not be read/.test(x)), refusedRead?.ok ? refusedRead.warnings : refusedRead])
  await t("Z03 POSITIVE · the editor OFFERS the market chart as the dated-series field (its card adds `market.chart`) and says, in its own words, what is refused", () => [/onClick=\{\(\) => addField\("market\.chart"\)\}/.test(ed) && /Market chart/.test(ed) && /no date or a future date/.test(ed) && /two sources with no labels/.test(ed) && D.DESIGN_FIELDS["market.chart"] !== undefined, null])
  const heldCard = (src: string) => /Market chart <span[^>]*>Held<\/span>/.test(src) && /Not offered/.test(src)
  await t("REGRESSION CONTROL · the OLD pin's state now FAILS: the editor no longer shows the market chart as HELD and 'not offered'", () => [!heldCard(ed), null])
  await t("POSITIVE CONTROL · the held-card finder recognises the old held card in a specimen", () => heldCard(`<p>Market chart <span className="x">Held</span></p><p>Not offered: the market reading a design binds to carries four dated figures</p>`))
}

// ═══ §E THE EDITOR (stripped source) ════════════════════════════════════════════════════════════════════════════════════
async function sectionEditor() {
  section("E · Z03 the editor wires every capability to a control (stripped source, with positive controls)")
  const F = "app/dashboard/marketing/studio/components/design-studio-editor.tsx"
  const ed = codeKeepStrings(F), edc = code(F)
  const has = (re: RegExp) => re.test(ed)
  await t("Z03 POSITIVE · direct manipulation: 8 resize handles + a rotate handle, marquee, snap guides and gap labels, arrow nudge (Shift 10)", () => [has(/const HANDLES[^\n]*"nw"[^\n]*"se"/) && has(/resizeBox\(/) && has(/rotateByPointer\(/) && has(/snapBox\(/) && has(/marquee/i) && has(/nudgeLayers\(/) && has(/gaps/), null])
  await t("Z03 POSITIVE · layer tree controls: rename, drag reorder, hide/show, lock/unlock, group/ungroup", () => [has(/renameLayer\(/) && has(/moveLayersTo\(/) && has(/toggleLayerFlag\(/) && has(/groupLayers\(/) && has(/ungroupLayers\(/) && has(/onDragStart/), null])
  await t("Z03 POSITIVE · inline rich text: contentEditable editor that styles a RANGE, and a visible text-fit warning", () => [has(/contentEditable/) && has(/styleTextRange\(/) && has(/retextRuns\(/) && has(/textFit\(/), null])
  await t("Z03 POSITIVE · conflict dialog: the refused save offers Merge and save / Keep mine / Reload theirs, and the merge goes through the save door", () => [has(/Merge and save/) && has(/Keep mine/) && has(/Reload theirs/) && /saveDesignAction\(opened\.id, [^)]*\{ mode/.test(ed.replace(/\s+/g, " ")) && has(/mergeDesignDocuments\(/), null])
  await t("Z03 NEGATIVE · autosave never fires while a conflict is open or a gesture is in flight (it would overwrite the choice)", () => [/useEffect\(\(\) => \{[\s\S]{0,400}(conflictRef\.current|conflict)[\s\S]{0,200}AUTOSAVE_MS/.test(ed) && /gestureRef\.current/.test(ed), null])
  await t("Z03 POSITIVE · named versions: save, list, compare and RESTORE are wired (restoreDesignVersionAction)", () => [has(/saveDesignVersionAction\(/) && has(/readDesignVersionAction\(/) && has(/restoreDesignVersionAction\(/) && has(/diffDesignDocuments\(/), null])
  const calls = (src: string, name: string) => new RegExp(`\\b${name}\\(`).test(src)
  await t("Z03 [kept] · the rewritten editor still CALLS the document's page-align and delete (alignToPage, removeLayer), as the base editor did — their one product consumer, so neither is left an orphan export", () => [calls(edc, "alignToPage") && calls(edc, "removeLayer"), null])
  await t("POSITIVE CONTROL · an import alone is not a call: a specimen that only imports alignToPage is caught", () => { const s = `import { alignToPage, removeLayer } from "x"\nconst a = 1`; return !calls(s, "alignToPage") && calls(`f(alignToPage(l, s, "left"))`, "alignToPage") })
  await t("Z03 POSITIVE · history: undo/redo through the coalescing history (a drag is one step)", () => [has(/historyPush\(/) && has(/historyUndo\(/) && has(/historyRedo\(/) && has(/Infinity/), null])
  await t("Z03 POSITIVE · shortcuts with a visible cheat sheet; the canvas is keyboard-operable (Enter selects, Tab walks the layers)", () => [has(/const SHORTCUTS/) && has(/Keyboard shortcuts/) && /e\.key === "Tab"/.test(ed) && has(/role="application"/), null])
  await t("Z03 POSITIVE · premium chrome on PLATFORM tokens (dark surround, champagne accent, display face) and a read/approve view under 1024 px", () => [has(/bg-vip-midnight/) && has(/vip-champagne/) && has(/font-display/) && has(/Editing needs a screen at least 1024 px wide/), null])
  await t("Z03 NEGATIVE · the editor calls no network itself (no fetch) and reaches only its three first-party modules (import budget)", () => {
    const imports = [...edc.matchAll(/from "(@\/[^"]+|\.{1,2}\/[^"]+)"/g)].map((m) => m[1])
    const fromS = [...ed.matchAll(/from "(@\/[^"]+|\.{1,2}\/[^"]+)"/g)].map((m) => m[1])
    const allowed = new Set(["@/app/actions/marketing-studio", "@/lib/design-studio/design-document", "@/components/ui/button"])
    return [!/\bfetch\(/.test(edc) && imports.length === 0 && fromS.length > 0 && fromS.every((i) => allowed.has(i)), fromS]
  })
  await t("POSITIVE CONTROL · the import finder sees an extra first-party import in a specimen", () => { const s = `import { X } from "@/lib/extra"`; return [...s.matchAll(/from "(@\/[^"]+)"/g)].map((m) => m[1]).some((i) => !["@/app/actions/marketing-studio"].includes(i)) })
  await t("Z03 POSITIVE · the editor never names a tenant or the reference subscriber, and shows no snake_case to a person (rendered labels)", () => {
    const REF = /kling|axen|your home sold guaranteed/i
    const visible = [...ed.matchAll(/>([^<>{}\n]{3,})</g)].map((m) => m[1].trim()).filter(Boolean)
    return [!REF.test(raw(F)) && visible.length > 50 && visible.every((s) => !/\b[a-z]+_[a-z]+\b/.test(s)), visible.filter((s) => /\b[a-z]+_[a-z]+\b/.test(s)).slice(0, 5)]
  })
  await t("POSITIVE CONTROL · the snake_case finder catches a specimen label", () => /\b[a-z]+_[a-z]+\b/.test("brand_primary"))
}

// ═══ §Z Z09 — asset permissions, approver boundaries, wrong-office refusal ════════════════════════════════════════════════
async function sectionRights() {
  section("Z · Z09 studio rights on a TWO-OFFICE tenant: the canonical oversight (assertOverseesAgentWork) and approver (requireMarketingApprover) rules")
  const { D, S, AA } = await modules()
  const w = await world()
  const AGENT1 = actor(U_AG1, BA), AGENT2 = actor(U_AG2, BA), BRK1 = actor(U_BRK1, BA, "broker"), OWN = actor(U_OWN, BA, "broker_owner"), OTHER = actor(U_OWNB, BB, "broker_owner")
  const d1 = await quiet(() => fixtureDesign(S, D, AGENT1, w.deps()))
  const d2 = await quiet(() => fixtureDesign(S, D, AGENT2, w.deps()))
  await t("Z09 [setup] · each agent creates a design in their own office", () => [d1.ok && d2.ok, { d1, d2 }])
  await t("Z09 POSITIVE · office 1's broker opens AND saves an office-1 agent's design (the canonical oversight admits it)", async () => {
    const r = await quiet(() => S.readDesign(BRK1, d1.id, w.deps()))
    const doc = clone(r.doc); doc.pages[0].layers.find((l: any) => l.id === "t3").text = "BROKER EDIT"
    const s = await quiet(() => S.saveDesign(BRK1, { id: d1.id, doc, baseRevision: r.revision }, w.deps()))
    return [r.ok && s.ok && rowOf(w.db, d1.id).metadata.design.doc.pages[0].layers.find((l: any) => l.id === "t3").text === "BROKER EDIT", { r: r.ok ? "ok" : r, s }]
  })
  await t("Z09 POSITIVE · the tenant owner (leadership, tenant-wide) opens office 2's design", async () => { const r = await quiet(() => S.readDesign(OWN, d2.id, w.deps())); return [r.ok === true, r.ok ? null : r] })
  await t("Z09 NEGATIVE · WRONG OFFICE: office 1's broker is refused office 2's design — read, save, version and restore — and nothing is written", async () => {
    const b4 = JSON.stringify(rowOf(w.db, d2.id)), n = designUpdates(w.db)
    const r = await quiet(() => S.readDesign(BRK1, d2.id, w.deps()))
    const ownerDoc = (await quiet(() => S.readDesign(AGENT2, d2.id, w.deps()))).doc
    // the CURRENT revision, so the office is the only thing that can refuse these
    const s = await quiet(() => S.saveDesign(BRK1, { id: d2.id, doc: ownerDoc, baseRevision: d2.revision }, w.deps()))
    const v = await quiet(() => S.saveDesignVersion(BRK1, { id: d2.id, name: "Not mine" }, w.deps()))
    const rs = await quiet(() => fn(S, "restoreDesignVersion")(BRK1, { id: d2.id, n: 1, baseRevision: d2.revision }, w.deps()))
    return [!r.ok && !s.ok && !v.ok && !rs.ok && /office|another agent|team/i.test(String(r.error)) && rs.conflict !== true && JSON.stringify(rowOf(w.db, d2.id)) === b4 && designUpdates(w.db) === n, { r: r.error, s: s.error, v: v.error, rs: rs.error }]
  })
  await t("Z09 [kept] · another agent in the same tenant is refused a colleague's design; another tenant's owner cannot even see it (existing authority, unchanged)", async () => {
    const a = await quiet(() => S.readDesign(AGENT2, d1.id, w.deps())), o = await quiet(() => S.readDesign(OTHER, d1.id, w.deps()))
    return [!a.ok && !o.ok && /not in your workspace/.test(String(o.error)), { a: a.error, o: o.error }]
  })
  await t("Z09 POSITIVE · APPROVER: office 1's broker may approve the office-1 design (the rule approveAsset calls)", async () => {
    const r = await AA.requireMarketingApprover({ brokerageId: BA, approverUserId: U_BRK1, approverUserType: "broker", table: "marketing_assets", id: d1.id, authority: "content_brand", client: w.db })
    return [r.ok === true, r.ok ? r.decision.basis : r]
  })
  await t("Z09 [kept] · APPROVER BOUNDARY: office 1's broker may NOT approve office 2's design; another tenant's owner may approve neither (existing authority, unchanged)", async () => {
    const a = await AA.requireMarketingApprover({ brokerageId: BA, approverUserId: U_BRK1, approverUserType: "broker", table: "marketing_assets", id: d2.id, authority: "content_brand", client: w.db })
    const b = await AA.requireMarketingApprover({ brokerageId: BB, approverUserId: U_OWNB, approverUserType: "broker_owner", table: "marketing_assets", id: d1.id, authority: "content_brand", client: w.db })
    return [a.ok === false && b.ok === false, { a: a.ok ? a.decision : a.reason, b: b.ok ? b.decision : b.reason }]
  })
  await t("Z09 NEGATIVE · ASSET PERMISSION: a version naming a photo whose right was WITHDRAWN since cannot be restored (the save's rights check runs again) — nothing written", async () => {
    const r = await quiet(() => S.readDesign(AGENT1, d1.id, w.deps()))
    const doc = clone(r.doc); const ph = doc.pages[0].layers.find((l: any) => l.id === "p1"); ph.assetRef = { table: "marketing_assets", id: PHOTO1 }
    const s = await quiet(() => S.saveDesign(AGENT1, { id: d1.id, doc, baseRevision: r.revision }, w.deps()))
    const v = await quiet(() => S.saveDesignVersion(AGENT1, { id: d1.id, name: "With the pool photo" }, w.deps()))
    const plain = clone(s.doc); plain.pages[0].layers.find((l: any) => l.id === "p1").assetRef = null; plain.pages[0].layers.find((l: any) => l.id === "p1").src = null
    const s2 = await quiet(() => S.saveDesign(AGENT1, { id: d1.id, doc: plain, baseRevision: s.revision }, w.deps()))
    rowOf(w.db, PHOTO1).rights = {} // the right is withdrawn after the version was named
    const b4 = JSON.stringify(rowOf(w.db, d1.id)), n = designUpdates(w.db)
    const rs = await quiet(() => fn(S, "restoreDesignVersion")(AGENT1, { id: d1.id, n: v.n, baseRevision: s2.revision }, w.deps()))
    return [s.ok && v.ok && s2.ok && rs.ok === false && /right/i.test(JSON.stringify(rs)) && JSON.stringify(rowOf(w.db, d1.id)) === b4 && designUpdates(w.db) === n, { s: s.ok, v, s2: s2.ok, rs }]
  })
  await t("Z09 POSITIVE · the studio's authority is the EXISTING one: the store's default oversight is assertOverseesAgentWork and the tenant comes from the actor, never a parameter", () => {
    const st = code("lib/design-studio/design-store.ts"), sts = codeKeepStrings("lib/design-studio/design-store.ts")
    const acts = codeKeepStrings("app/actions/marketing-studio.ts")
    const door = /export async function restoreDesignVersionAction\(designId: string, n: number, baseRevision: number\)\s*\{\s*const door = await designDoor\(\)\s*if \(!door\.ok\)/.test(acts)
    return [/assertOverseesAgentWork/.test(st) && /"@\/lib\/auth\/agent-work-oversight"/.test(sts) && door && !/brokerageId:\s*string[^)]*\)\s*\{\s*const door/.test(acts), { door }]
  })
}

async function main() {
  console.log(`WAVE 159 ZS — the advanced Design Studio (root: ${ROOT === process.cwd() ? "worktree" : ROOT})`)
  for (const [name, f] of [["M", sectionManipulation], ["L", sectionLayers], ["T", sectionText], ["H", sectionHistory], ["I", sectionDrawing], ["C", sectionConflict], ["B", sectionBrandData], ["E", sectionEditor], ["Z", sectionRights]] as const) {
    try { await f() } catch (e) { check(`§${name} could not run: ${(e as Error)?.message ?? e}`, false) }
  }
  check("the proof made no network request", G.__ZS.net.length === 0, G.__ZS.net)
  console.log(`\n${passed} passed, ${failed} failed`)
  console.log(failed === 0 ? "WAVE159_ZS_PASS" : "WAVE159_ZS_FAIL")
  console.log("BLIND SPOTS:")
  console.log("  - SIMULATED: in-memory database and storage; no live RLS, bucket or session. The session doors in app/actions/marketing-studio.ts are judged by stripped source; their bodies (design-store.ts) are driven.")
  console.log("  - The approve stamp is written here in approveAsset's shape (the door needs a session); its authority check (requireMarketingApprover) is driven for real.")
  console.log("  - The editor UI is not driven here (no DOM); its wiring is judged by stripped source and its look and behaviour by the lane's headless-Chromium renders (RENDERED, outside this guard).")
  console.log("  - PDF parity is judged by the PDF's own objects (shading types, blend and alpha states) and the PNG by pixels; the PDF is not rasterised here.")
  console.log("  - The market chart is drawn only from a DATED SERIES (wave 159, lane MD): the contract and the bars are driven in the document model and through the store's preview and PDF export (warnings) over the in-memory database; the PDF's bars are not read back from the bytes, and the editor's card is judged by stripped source. The series is this tenant's stored market_data readings — no provider is read, and a ZIP with fewer than two dated readings prints the held line.")
  process.exit(failed === 0 ? 0 : 1)
}
main()
