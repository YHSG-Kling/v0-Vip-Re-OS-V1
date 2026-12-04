#!/usr/bin/env tsx
/**
 * scripts/wave159-l-guard.ts — wave 159, lane 159L. THE LEGAL DRAFTS STAY HELD, AND NOTHING READS THEM.
 *
 * Lane 159L wrote legal and disclosure drafts under docs/legal/drafts/<version>/ for licensed counsel. None is in force. This
 * proof holds that, and holds the clause map that ties each clause to the surface that must show it:
 *
 *   §A  CENSUS — every draft under docs/legal/drafts/** carries "DRAFT — NOT IN FORCE — requires review by licensed counsel" on
 *       line 1 AND the platform banner the template machinery reads (lib/legal/subscription-agreement.ts isDraftMarked), a
 *       `Version:` line naming its folder's version, a Document ID matching its file number and unique across the folder, a
 *       HELD status, the four required sections, every [[VARIABLE]] listed, no price literal, no British spelling of License, no
 *       model name, a dated Sources section, no release state stamped MET, and every cited path / symbol present (stripped source).
 *   §B  THE PRODUCT REFUSES THEM — driven, not read: templateActivationRefusal refuses each draft recorded as approved and hashed;
 *       resolveActivePrivacyNotice keeps the privacy notice PENDING when the active approved row's body is draft 04;
 *       consentWordingActivation holds every draft wording when the recorded approval carries a draft FILE's hash.
 *       Positive controls: the same texts without their header lines ARE activatable / active — so the header is what holds them.
 *   §C  NOTHING READS THEM — no file under app/, lib/, components/ (or a root middleware / proxy / config file) imports or names
 *       docs/legal/drafts in comment-stripped source, and no draft is copied into public/. Positive controls: a planted import is
 *       caught; the same path inside a comment (a tombstone) is not.
 *   §D  THE CLAUSE MAP — covers every draft, every C15 door key (CONSENT_DOOR_COLLECTS) and every consent-store key
 *       (CONSENT_WORDING_STORE), both DERIVED from the product module; every owner is a registered manager key or `owner`; every
 *       path exists; every "Today" value is in the map's vocabulary; every door row's files render ConsentBoxes with that door;
 *       and every app file that renders <ConsentBoxes> is named in a door row (a new capture surface cannot appear unmapped).
 *   §E  INDEXES — docs/legal/README.md and the folder's 00 index name every draft file.
 *   §F  SUBMITTED TEXT — SUBMITTED-TEXT-SHA256.tsv records agreementContentHash of each file exactly as submitted; an edit after
 *       submission must update the register in the same change, so "which text did counsel read" has one answer.
 *   §G  OWNER RULING — every C15 door collects a phone field (the drafts restate it; collecting a phone is not permission).
 *
 * Every product module is loaded from ROOT. No database, no provider, no network (fetch is a counted refusal). Nothing is written.
 *
 * RED AT BASE: W159L_ROOT=<base tree> — docs/legal/drafts does not exist there, so the census, the clause map and the indexes fail.
 *
 * Run: NODE_OPTIONS=--max-old-space-size=3072 npx tsx --conditions=react-server scripts/wave159-l-guard.ts
 */
import { registerHooks } from "node:module"
import { readFileSync, existsSync, statSync, readdirSync } from "node:fs"
import { pathToFileURL } from "node:url"
import { join, relative, basename } from "node:path"
import { createHash } from "node:crypto"
import { memSupabase } from "./in-memory-supabase"
import { stripComments, blankStrings } from "./strip-comments"

const ROOT = process.env.W159L_ROOT || process.cwd()
let passed = 0, failed = 0
const fails: string[] = []
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; console.log(`  ✓ ${name}`) } else { failed++; fails.push(name); console.log(`  ✗ ${name}${detail === undefined ? "" : ` — ${JSON.stringify(detail)?.slice(0, 400)}`}`) }
}
const section = (s: string) => console.log(`\n═══ ${s} ═══`)
const has = (f: string): boolean => existsSync(join(ROOT, f))
const raw = (f: string): string => { const p = join(ROOT, f); return existsSync(p) && !statSync(p).isDirectory() ? readFileSync(p, "utf8") : "" }

// ── seams (installed BEFORE any product module loads) ─────────────────────────────────────────────────────────────────────────
const G = globalThis as any
G.__C = { mem: null as unknown, fetches: 0 }
G.fetch = async () => { G.__C.fetches++; throw new Error("network is a counted refusal in this proof") }
const BY_SPEC: Record<string, string> = {
  "server-only": "export {}",
  "next/cache": "export function revalidatePath(){}; export function revalidateTag(){}; export function unstable_noStore(){}; export function unstable_cache(f){ return f }",
  "next/headers": "export async function headers(){ return new Map() }; export async function cookies(){ return { get(){}, getAll(){ return [] }, set(){}, delete(){} } }",
  "@/lib/supabase/service": "export function createServiceClient(){ return globalThis.__C.mem }",
  "@/lib/supabase/server": "export async function createClient(){ return globalThis.__C.mem }",
}
const dataUrl = (c: string) => `data:text/javascript,${encodeURIComponent(c)}`
function aliasPath(rel: string): string | null {
  for (const c of [rel, `${rel}.ts`, `${rel}.tsx`, `${rel}/index.ts`, `${rel}/index.tsx`]) { const p = join(ROOT, c); if (existsSync(p) && !statSync(p).isDirectory()) return p }
  return null
}
registerHooks({
  resolve(spec: string, ctx: any, next: any) {
    if (BY_SPEC[spec] !== undefined) return { url: dataUrl(BY_SPEC[spec]), shortCircuit: true }
    const aliased = spec.startsWith("@/") ? aliasPath(spec.slice(2)) : null
    return aliased ? { url: pathToFileURL(aliased).href, shortCircuit: true } : next(spec, ctx)
  },
})
const load = async (p: string): Promise<any> => { if (!has(p)) return {}; try { return await import(pathToFileURL(join(ROOT, p)).href) } catch (e) { console.log(`  · could not load ${p}: ${(e as Error).message}`); return {} } }

// ── the rules (pure finders; each has a positive control below) ───────────────────────────────────────────────────────────────
const NOT_IN_FORCE = "DRAFT — NOT IN FORCE — requires review by licensed counsel"
const DRAFTS_DIR = "docs/legal/drafts"
/** The deliverable set the brief names: the index, the clause map and the fifteen drafts (02–17). */
const REQUIRED_NUMBERS = Array.from({ length: 18 }, (_, i) => String(i).padStart(2, "0"))
const REQUIRED_SECTIONS = ["In plain English", "Variables", "Sources", "Questions for counsel"]
const TODAY_VOCAB = ["Present", "Partial", "Held", "Missing", "Defect", "Not verified", "Not found"]

const headings = (t: string) => t.split("\n").filter((l) => /^#{1,3}\s/.test(l)).map((l) => l.toLowerCase())
const missingSections = (t: string, req: readonly string[]) => req.filter((r) => !headings(t).some((h) => h.includes(r.toLowerCase())))
const versionLine = (t: string): string | null => t.split("\n").slice(0, 15).find((l) => /^Version:\s*\S+/.test(l)) ?? null
const documentId = (t: string): string | null => /Document ID:\s*(VIP-LEGAL-W\d+-\d{2})\b/.exec(t.split("\n").slice(0, 15).join("\n"))?.[1] ?? null
const statusHeld = (t: string): boolean => t.split("\n").slice(0, 15).some((l) => /\*\*Status\.\*\*/.test(l) && /\bHELD\b/.test(l))
function priceLiterals(t: string): string[] {
  const out: string[] = []
  t.split("\n").forEach((l, i) => { for (const re of [/\$\d/g, /\bper[\s-]month\b/gi, /\/mo\b/gi]) for (const m of l.matchAll(re)) out.push(`line ${i + 1}: ${l.slice(Math.max(0, (m.index ?? 0) - 20), (m.index ?? 0) + 24)}`) })
  return out
}
// The British spelling is assembled from fragments so this file does not carry it either.
const BRITISH_RE = new RegExp(["lic", "enc"].join(""), "i")
const britishSpellings = (t: string): string[] => t.split("\n").flatMap((l, i) => (BRITISH_RE.test(l) ? [`line ${i + 1}`] : []))
// Model family tokens ASSEMBLED from fragments (owner rule: no model name in any repo file, this one included).
const MODEL_FRAGMENTS: readonly (readonly string[])[] = [
  ["cla", "ude"], ["gpt-?\\d"], ["gpt-?[45]o"], ["gem", "ini"], ["son", "net"], ["op", "us"], ["hai", "ku"],
  ["lla", "ma"], ["mis", "tral"], ["gr", "ok"], ["o[134]-mini"], ["so", "nar"],
]
const MODEL_RE = new RegExp(`\\b(${MODEL_FRAGMENTS.map((f) => f.join("")).join("|")})\\b`, "i")
const modelNames = (t: string): string[] => t.split("\n").flatMap((l, i) => { const m = MODEL_RE.exec(l); return m ? [`line ${i + 1}: ${m[0]}`] : [] })
const variablesUsed = (t: string) => new Set([...t.matchAll(/\[\[([A-Z0-9_]+)\]\]/g)].map((m) => m[1]))
function variablesListed(t: string): Set<string> | null {
  const lines = t.split("\n")
  const start = lines.findIndex((l) => /^#{1,4}\s+.*variables/i.test(l))
  if (start === -1) return null
  const level = (lines[start].match(/^#+/) ?? ["#"])[0].length
  const stop = new RegExp(`^#{1,${level}}\\s`)
  const out = new Set<string>()
  for (let i = start + 1; i < lines.length && !stop.test(lines[i]); i++) for (const m of lines[i].matchAll(/\[\[([A-Z0-9_]+)\]\]/g)) out.add(m[1])
  return out
}
function sectionBody(t: string, name: RegExp): string | null {
  const lines = t.split("\n")
  const start = lines.findIndex((l) => /^#{1,3}\s/.test(l) && name.test(l))
  if (start === -1) return null
  const level = (lines[start].match(/^#+/) ?? ["#"])[0].length
  const stop = new RegExp(`^#{1,${level}}\\s`)
  const body: string[] = [lines[start]]
  for (let i = start + 1; i < lines.length && !stop.test(lines[i]); i++) body.push(lines[i])
  return body.join("\n")
}
/** A Sources section dates what it relied on: a YYYY-MM-DD retrieval date, or a commit it was read at. */
const sourcesDated = (t: string): boolean => { const s = sectionBody(t, /sources/i); return !!s && (/\b20\d\d-\d\d-\d\d\b/.test(s) || /\bcommit\b/i.test(s)) }
/** A release state written as MET (anything but NOT MET). */
const releaseStampedMet = (t: string): boolean => [...t.matchAll(/LEGAL\/LICENSING READY\W+(NOT\s+)?MET\b/gi)].some((m) => !m[1])
interface Citation { path: string; symbol: string | null; line: number }
function citations(t: string): Citation[] {
  const out: Citation[] = []
  const re = /`((?:app|lib|scripts|supabase|docs|components)\/[A-Za-z0-9_./\-[\]]+\.(?:ts|tsx|sql|md|json))(?:::([A-Za-z_$][A-Za-z0-9_$]*))?`/g
  t.split("\n").forEach((l, i) => { for (const m of l.matchAll(re)) out.push({ path: m[1], symbol: m[2] ?? null, line: i + 1 }) })
  return out
}
function symbolDefinedIn(stripped: string, sym: string): boolean {
  const s = sym.replace(/\$/g, "\\$")
  if (new RegExp(`\\b(?:function|const|let|var|class|type|interface|enum)\\s+${s}\\b`).test(stripped)) return true
  return new RegExp(`^\\s*(?:export\\s+)?(?:async\\s+)?(?:readonly\\s+)?${s}\\s*[(:=]`, "m").test(stripped)
}
/** Remove the two header lines (and the blockquote spacer between them) — the text a counsel-approved version would store. */
const withoutHeader = (t: string): string => t.split("\n").filter((l, i) => !(i < 4 && (l.includes(NOT_IN_FORCE) || /OWNER AND QUALIFIED LEGAL COUNSEL REVIEW/.test(l) || /^>\s*$/.test(l)))).join("\n")
/** Does this comment-stripped source import or name the drafts folder? */
const DRAFT_READ_RES = [/docs\/legal\/drafts/, /legal\/drafts\/v\d{4}/, /["'`]legal["'`]\s*,\s*["'`]drafts["'`]/]
const readsDrafts = (stripped: string): boolean => DRAFT_READ_RES.some((re) => re.test(stripped))
const rendersConsentBoxes = (src: string): boolean => /<ConsentBoxes\b/.test(blankStrings(src))
const namesDoor = (src: string, door: string): boolean => new RegExp(`["'\`]${door}["'\`]`).test(stripComments(src))

function walk(dirRel: string, exts: RegExp, out: string[] = []): string[] {
  const abs = join(ROOT, dirRel)
  if (!existsSync(abs)) return out
  for (const e of readdirSync(abs)) {
    if (e === "node_modules" || e.startsWith(".")) continue
    const rel = `${dirRel}/${e}`
    if (statSync(join(ROOT, rel)).isDirectory()) walk(rel, exts, out)
    else if (exts.test(e)) out.push(rel)
  }
  return out
}

async function main() {
  const agreement = await load("lib/legal/subscription-agreement.ts")
  const privacy = await load("lib/privacy/privacy-notice-evidence.ts")
  const consent = await load("lib/kernel/compliance/consent-component.ts")
  const registry = await load("lib/kernel/manager-registry.ts")
  const isDraftMarked: (t: string) => boolean = agreement.isDraftMarked ?? (() => false)
  const contentHash: (t: string) => string = agreement.agreementContentHash ?? ((t: string) => createHash("sha256").update(t).digest("hex"))
  const sha256 = (t: string) => createHash("sha256").update(t, "utf8").digest("hex")

  // ═══ §A CENSUS ═══════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("A — every draft is marked, versioned and clean")
  const files = walk(DRAFTS_DIR, /\.md$/i).sort()
  check(`A1 the drafts folder exists and holds Markdown drafts (${files.length} under ${DRAFTS_DIR})`, files.length > 0)
  const folders = [...new Set(files.map((f) => f.split("/").slice(0, -1).join("/")))]
  for (const folder of folders) {
    const ver = basename(folder)
    const inFolder = files.filter((f) => f.startsWith(`${folder}/`))
    const numbers = inFolder.map((f) => /^(\d{2})-/.exec(basename(f))?.[1]).filter(Boolean) as string[]
    const missingNos = REQUIRED_NUMBERS.filter((n) => !numbers.includes(n))
    check(`A2 ${folder}: the deliverable set 00–17 is present (${numbers.length} numbered files)`, missingNos.length === 0, { missing: missingNos })
    const ids = inFolder.map((f) => documentId(raw(f)))
    const dupes = ids.filter((id, i) => id && ids.indexOf(id) !== i)
    check(`A3 ${folder}: every Document ID is unique (${ids.filter(Boolean).length} ids)`, dupes.length === 0, { dupes })
    for (const f of inFolder) {
      const t = raw(f)
      const n = /^(\d{2})-/.exec(basename(f))?.[1] ?? "??"
      const short = relative(DRAFTS_DIR, f)
      const problems: string[] = []
      if (!t.split("\n")[0]?.includes(NOT_IN_FORCE)) problems.push("line 1 lacks the NOT IN FORCE header")
      if (!isDraftMarked(t)) problems.push("the platform banner (isDraftMarked) is absent")
      const v = versionLine(t)
      if (!v) problems.push("no Version: line in the first 15 lines")
      else if (!v.includes(ver)) problems.push(`Version: line does not name the folder version ${ver}`)
      const id = documentId(t)
      if (!id || !id.endsWith(`-${n}`)) problems.push(`Document ID ${id ?? "(none)"} does not end in -${n}`)
      if (!statusHeld(t)) problems.push("no **Status.** line saying HELD")
      const miss = missingSections(t, REQUIRED_SECTIONS)
      if (miss.length) problems.push(`missing sections: ${miss.join(", ")}`)
      const listed = variablesListed(t)
      const unlisted = [...variablesUsed(t)].filter((x) => !(listed ?? new Set()).has(x))
      if (listed === null) problems.push("no Variables table")
      if (unlisted.length) problems.push(`unlisted variables: ${unlisted.join(", ")}`)
      const price = priceLiterals(t); if (price.length) problems.push(`price literal: ${price.slice(0, 3).join(" | ")}`)
      const brit = britishSpellings(t); if (brit.length) problems.push(`British spelling at ${brit.slice(0, 3).join(", ")}`)
      const models = modelNames(t); if (models.length) problems.push(`model name: ${models.slice(0, 3).join(" | ")}`)
      if (!sourcesDated(t)) problems.push("Sources section is missing or undated")
      if (releaseStampedMet(t)) problems.push("a release state is stamped MET")
      check(`A4 ${short}: header, banner, version, ID, HELD, sections, variables, no price / spelling / model name, dated sources`, problems.length === 0, problems)
      const cites = citations(t)
      const missingPaths = [...new Set(cites.filter((c) => !has(c.path)).map((c) => c.path))]
      const badSymbols = [...new Set(cites.filter((c) => c.symbol && has(c.path)).filter((c) => !/\.(ts|tsx)$/.test(c.path) || !symbolDefinedIn(stripComments(raw(c.path)), c.symbol!)).map((c) => `${c.path}::${c.symbol} (line ${c.line})`))]
      check(`A5 ${short}: all ${new Set(cites.map((c) => c.path)).size} cited paths exist and all ${cites.filter((c) => c.symbol).length} cited symbols are defined (stripped source)`, missingPaths.length === 0 && badSymbols.length === 0, { missingPaths, badSymbols })
    }
  }
  check("A POSITIVE CONTROL the header / version / ID / HELD finders refuse a bare file and admit a marked one",
    !statusHeld("# T\nVersion: 1\n") && versionLine("# T\n\ntext\n") === null && documentId("Document ID: VIP-LEGAL-W159-04 ·") === "VIP-LEGAL-W159-04" && statusHeld("**Status.** HELD for counsel."))
  check("A POSITIVE CONTROL isDraftMarked (the product's reader) recognises the platform banner and not the NOT IN FORCE line alone",
    isDraftMarked(`> **${agreement.DRAFT_BANNER ?? "(banner missing)"}**`) && !isDraftMarked(`> **${NOT_IN_FORCE}**`))
  check("A POSITIVE CONTROL price, spelling and model-name finders each catch their defect",
    priceLiterals("costs $49, billed per month, 49/mo").length === 3 && priceLiterals("a/moment").length === 0
    && britishSpellings(`a ${["lic", "ence"].join("")}`).length === 1 && britishSpellings("License licensed").length === 0
    && modelNames(`routed to ${MODEL_FRAGMENTS[0].join("")}`).length === 1 && modelNames("Anthropic and Google are vendors").length === 0)
  check("A POSITIVE CONTROL an unlisted variable, an undated Sources section and a MET release stamp are each caught",
    (() => { const d = "## Variables\n| `[[A]]` |\n## Body\n[[A]] [[B]]\n"; return !variablesListed(d)!.has("B") && variablesUsed(d).has("B") })()
    && !sourcesDated("## Sources\n- a statute\n") && sourcesDated("## Sources (retrieved 2026-12-04)\n") && sourcesDated("## Sources\nread at commit `abc`\n")
    && releaseStampedMet("LEGAL/LICENSING READY: MET") && !releaseStampedMet("LEGAL/LICENSING READY: NOT MET") && !releaseStampedMet("LEGAL/LICENSING READY remains NOT MET"))
  check("A POSITIVE CONTROL the citation finder parses bracketed route paths and refuses a comment-only definition",
    citations("`app/p/[agentSlug]/page.tsx` and `lib/a.ts::b`").length === 2 && !symbolDefinedIn(stripComments("// export function ghost() {}\n"), "ghost") && symbolDefinedIn(stripComments("export function real() {}\n"), "real"))

  // ═══ §B THE PRODUCT REFUSES THEM ═════════════════════════════════════════════════════════════════════════════════════════
  section("B — the product's own activation rules refuse every draft")
  const refusal: ((t: Record<string, unknown>) => string | null) | undefined = agreement.templateActivationRefusal
  check("B0 the template activation rule and the privacy-notice resolver load from ROOT", typeof refusal === "function" && typeof privacy.resolveActivePrivacyNotice === "function")
  if (typeof refusal === "function") {
    const accepted = files.filter((f) => refusal({ approval_status: "approved", body_text: raw(f), content_sha256: contentHash(raw(f)) }) === null)
    check(`B1 templateActivationRefusal refuses all ${files.length} drafts recorded as APPROVED with their content hash (the banner holds them)`, files.length > 0 && accepted.length === 0, { accepted })
    const specimen = files.find((f) => /\/04-/.test(f)) ?? files[0]
    const bare = specimen ? withoutHeader(raw(specimen)) : ""
    check("B1 POSITIVE CONTROL the same draft without its two header lines, approved and hashed, IS activatable (so the header is what refuses it)",
      !!specimen && !isDraftMarked(bare) && refusal({ approval_status: "approved", body_text: bare, content_sha256: contentHash(bare) }) === null)
    const onlyNotInForce = bare ? `> **${NOT_IN_FORCE}**\n\n${bare}` : ""
    check("B2 FINDING the product reads only the platform banner: a text carrying ONLY the NOT IN FORCE line would be activatable — which is why A4 requires both lines",
      !!onlyNotInForce && refusal({ approval_status: "approved", body_text: onlyNotInForce, content_sha256: contentHash(onlyNotInForce) }) === null)
  }
  if (typeof privacy.resolveActivePrivacyNotice === "function") {
    const d04 = files.find((f) => /\/04-/.test(f))
    const seed = (body: string) => memSupabase({ platform_contract_templates: [{ id: "00000000-0000-4000-8000-000000000159", name: "Privacy notice", version: 1, version_label: "v2026-12-04-draft", contract_type: "privacy_notice", approval_status: "approved", is_active: true, content_sha256: contentHash(body), body_text: body, updated_at: "2026-12-04T12:00:00.000Z" }] }, { uuidIds: true })
    const pend = d04 ? await privacy.resolveActivePrivacyNotice(seed(raw(d04))) : null
    check("B3 resolveActivePrivacyNotice stays PENDING when the active, approved, hashed row's body is draft 04", pend?.state === "pending", pend)
    const act = d04 ? await privacy.resolveActivePrivacyNotice(seed(withoutHeader(raw(d04)))) : null
    check("B3 POSITIVE CONTROL the same row with the header lines removed resolves ACTIVE (the resolver is not refusing everything)", act?.state === "active", act?.state)
  }
  const store: Array<{ key: string; version: string; status: string; template: string | null }> = consent.CONSENT_WORDING_STORE ?? []
  if (typeof consent.consentWordingActivation === "function" && store.length) {
    const drafts = store.filter((e) => e.status === "draft_requires_approval" && e.template)
    const d07 = files.find((f) => /\/07-/.test(f))
    const approval = (e: { key: string; version: string }, hash: string) => [{ name: e.key, version_label: e.version, content_sha256: hash, approval_status: "approved", is_active: true, approved_by: "owner-record", approved_at: "2026-12-04T00:00:00Z" }]
    const leaked = drafts.filter((e) => consent.consentWordingActivation(e, approval(e, contentHash(raw(d07 ?? ""))), sha256).state === "active").map((e) => e.key)
    check(`B4 an approval carrying a draft FILE's hash activates none of the ${drafts.length} held consent wordings (approval binds the exact wording, not a document about it)`, drafts.length > 0 && !!d07 && leaked.length === 0, { leaked })
    const exact = drafts.filter((e) => consent.consentWordingActivation(e, approval(e, sha256(e.template!)), sha256).state === "active").length
    check("B4 POSITIVE CONTROL an approval of the exact wording's hash, version and approver does activate each one", exact === drafts.length && exact > 0, { exact, of: drafts.length })
  } else check("B4 the consent-wording store and its activation rule load from ROOT", false)

  // ═══ §C NOTHING READS THEM ═══════════════════════════════════════════════════════════════════════════════════════════════
  section("C — no application code imports or reads a draft; no draft is served")
  const CODE_EXT = /\.(ts|tsx|js|jsx|mjs|cjs)$/
  const roots = ["app", "lib", "components", "hooks", "contexts"].filter(has)
  const rootFiles = existsSync(ROOT) ? readdirSync(ROOT).filter((e) => /^(middleware|proxy|instrumentation|next\.config)\.(ts|js|mjs|cjs)$/.test(e)) : []
  const scanned = [...roots.flatMap((r) => walk(r, CODE_EXT)), ...rootFiles]
  const readers = scanned.filter((f) => readsDrafts(stripComments(raw(f))))
  check(`C1 none of ${scanned.length} application files (${[...roots, ...rootFiles].join(", ")}) imports or names ${DRAFTS_DIR} in comment-stripped source`, scanned.length > 0 && readers.length === 0, { readers })
  const publicText = walk("public", /\.(md|markdown|html?|txt|json)$/i)
  const served = publicText.filter((f) => { const t = raw(f); return t.includes(NOT_IN_FORCE) || /VIP-LEGAL-W159-\d{2}/.test(t) })
  check(`C2 no draft is copied into public/ (${publicText.length} text files read)`, served.length === 0, { served })
  check("C POSITIVE CONTROL a planted import of a draft is caught, a path-segment join is caught, and the same path in a comment (a tombstone) is not",
    readsDrafts(stripComments(`import notice from "@/docs/legal/drafts/v2026-12-04/04-PRIVACY-NOTICE.md"\n`))
    && readsDrafts(stripComments(`const p = join(process.cwd(), "docs", "legal", "drafts")\n`))
    && !readsDrafts(stripComments(`// the text lives in docs/legal/drafts/v2026-12-04 and is never imported\nexport const x = 1\n`)))

  // ═══ §D THE CLAUSE MAP ═══════════════════════════════════════════════════════════════════════════════════════════════════
  section("D — the clause map covers every draft, door and consent key")
  const mapFile = files.find((f) => /\/01-CLAUSE-MAP\.md$/.test(f)) ?? ""
  const map = raw(mapFile)
  check(`D1 the clause map exists (${mapFile || "absent"})`, !!map)
  const rows = map.split("\n").filter((l) => /^\|\s*CM-\d{2}-[A-Z0-9]+\s*\|/.test(l)).map((l) => l.split("|").slice(1, -1).map((c) => c.trim()))
  const header = map.split("\n").find((l) => /^\|\s*ID\s*\|/.test(l))?.split("|").slice(1, -1).map((c) => c.trim().toLowerCase()) ?? []
  const col = (name: string) => header.findIndex((h) => h.includes(name))
  const [cId, cClause, cSurface, cOwner, cToday] = [col("id"), col("clause"), col("surface"), col("owner"), col("today")]
  check(`D1 the map has the columns ID, clause, surface, owner manager and today, and ${rows.length} rows`, [cId, cClause, cSurface, cOwner, cToday].every((i) => i >= 0) && rows.length > 0, header)
  const ids = rows.map((r) => r[cId])
  check("D2 every row ID is unique", new Set(ids).size === ids.length, ids.filter((x, i) => ids.indexOf(x) !== i))
  const draftNos = files.filter((f) => f.startsWith(mapFile.split("/").slice(0, -1).join("/") + "/")).map((f) => /^(\d{2})-/.exec(basename(f))?.[1]).filter((n): n is string => !!n && n !== "00" && n !== "01")
  const unmapped = draftNos.filter((n) => !ids.some((id) => id.startsWith(`CM-${n}-`)))
  check(`D3 every draft 02–17 present in the folder has at least one clause-map row (${draftNos.length} drafts)`, draftNos.length > 0 && unmapped.length === 0, { unmapped })
  const doorKeys = Object.keys(consent.CONSENT_DOOR_COLLECTS ?? {})
  const storeKeys = store.map((e) => e.key)
  const missingDoors = doorKeys.filter((k) => !map.includes(`\`${k}\``))
  const missingStore = storeKeys.filter((k) => !map.includes(`\`${k}\``))
  check(`D4 every C15 door key (${doorKeys.length}, derived from CONSENT_DOOR_COLLECTS) and every consent-store key (${storeKeys.length}, from CONSENT_WORDING_STORE) is named in the map`, doorKeys.length > 0 && storeKeys.length > 0 && missingDoors.length === 0 && missingStore.length === 0, { missingDoors, missingStore })
  const managerKeys = new Set([...Object.keys(registry.MANAGERS ?? {}), ...Object.keys(registry.PLATFORM_MANAGERS ?? {}), "owner"])
  const ownerOk = (cell: string) => { const toks = [...cell.matchAll(/`([a-z_]+)`/g)].map((m) => m[1]); return toks.length > 0 && toks.every((t) => managerKeys.has(t)) }
  const badOwners = rows.filter((r) => !ownerOk(r[cOwner] ?? "")).map((r) => `${r[cId]}: ${r[cOwner]}`)
  check(`D5 every owner is a registered manager key or \`owner\` (${managerKeys.size - 1} registry keys)`, managerKeys.size > 1 && badOwners.length === 0, badOwners)
  // "marketing_agent" is the tombstoned manager (m618) — a retired key must not read as a valid owner.
  check("D5 POSITIVE CONTROL a tombstoned manager key and a free-text owner are each refused", !ownerOk("`marketing_agent`") && !ownerOk("Marketing team") && ownerOk("`compliance_officer`"))
  const badToday = rows.filter((r) => !TODAY_VOCAB.some((v) => (r[cToday] ?? "").startsWith(v))).map((r) => `${r[cId]}: ${r[cToday]}`)
  check(`D6 every "Today" value starts with the map's vocabulary (${TODAY_VOCAB.join(" / ")})`, badToday.length === 0, badToday)
  const mapPaths = [...new Set([...map.matchAll(/`((?:app|lib|scripts|docs|components|supabase)\/[^`\s]+?)(?:::[A-Za-z_$][\w$]*)?`/g)].map((m) => m[1]))]
  const absentPaths = mapPaths.filter((p) => !has(p))
  check(`D7 every path the map names exists (${mapPaths.length} paths)`, mapPaths.length > 0 && absentPaths.length === 0, absentPaths)
  const doorRows = new Map<string, string[]>()
  for (const r of rows) { const m = /door `([a-z_]+)`/.exec(r[cClause] ?? ""); if (m) doorRows.set(m[1], [...(r[cSurface] ?? "").matchAll(/`((?:app|components)\/[^`]+)`/g)].map((x) => x[1])) }
  const doorProblems: string[] = []
  for (const k of doorKeys) {
    const fs = doorRows.get(k) ?? []
    if (!fs.length) { doorProblems.push(`${k}: no door row with a file`); continue }
    for (const f of fs) { const src = raw(f); if (!rendersConsentBoxes(src) || !namesDoor(src, k)) doorProblems.push(`${k}: ${f} does not render ConsentBoxes with this door`) }
  }
  check(`D8 every door row names files that render <ConsentBoxes> with that door key (${doorKeys.length} doors, ${[...doorRows.values()].flat().length} files)`, doorKeys.length > 0 && doorProblems.length === 0, doorProblems)
  const listed = new Set([...doorRows.values()].flat())
  const capturing = ["app", "components"].filter(has).flatMap((r) => walk(r, /\.tsx$/)).filter((f) => !/\/ConsentBoxes\.tsx$/.test(f) && rendersConsentBoxes(raw(f)))
  const unlistedSurfaces = capturing.filter((f) => !listed.has(f))
  check(`D9 every app file that renders <ConsentBoxes> (${capturing.length}) is named in a door row — a new capture surface cannot appear unmapped`, capturing.length > 0 && unlistedSurfaces.length === 0, unlistedSurfaces)
  check("D POSITIVE CONTROL the capture-surface finders: JSX use is caught, a quoted mention is not, and the door must be named as a literal",
    rendersConsentBoxes(`return <form><ConsentBoxes door="web_form" /></form>`) && !rendersConsentBoxes(`const s = "<ConsentBoxes door=x />"`)
    && namesDoor(`<ConsentBoxes door="web_form" />`, "web_form") && !namesDoor(`// door="web_form"\n<ConsentBoxes door={d} />`, "web_form"))

  // ═══ §E INDEXES ══════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("E — both indexes name every draft")
  const readme = raw("docs/legal/README.md")
  const index = raw(files.find((f) => /\/00-/.test(f)) ?? "")
  const notInReadme = files.filter((f) => !readme.includes(relative("docs/legal", f)))
  const notInIndex = files.filter((f) => !index.includes(basename(f)))
  check(`E1 docs/legal/README.md names every draft by its path under docs/legal (${files.length})`, files.length > 0 && notInReadme.length === 0, notInReadme)
  check(`E2 the folder's 00 index names every draft file`, !!index && notInIndex.length === 0, notInIndex)

  // ═══ §F SUBMITTED TEXT ═══════════════════════════════════════════════════════════════════════════════════════════════════
  section("F — the register of submitted text matches every file")
  for (const folder of folders) {
    const regPath = `${folder}/SUBMITTED-TEXT-SHA256.tsv`
    const reg = raw(regPath)
    const regRows = new Map(reg.split("\n").slice(1).filter((l) => l.includes("\t")).map((l) => l.split("\t")).map(([f, h]) => [f.trim(), (h ?? "").trim()]))
    const inFolder = files.filter((f) => f.startsWith(`${folder}/`))
    const wrong = inFolder.filter((f) => regRows.get(basename(f)) !== contentHash(raw(f))).map((f) => `${basename(f)}\t${contentHash(raw(f))}`)
    const stale = [...regRows.keys()].filter((k) => !inFolder.some((f) => basename(f) === k))
    check(`F1 ${regPath}: one row per draft, each the agreementContentHash of the file as it stands (${inFolder.length} files)`, !!reg && wrong.length === 0 && stale.length === 0, { replaceWith: wrong, stale })
  }
  check("F POSITIVE CONTROL the content hash changes with one character and ignores trailing whitespace (the product's own normal form)",
    contentHash("Terms.") !== contentHash("Terms!") && contentHash("Terms.  \n") === contentHash("Terms."))

  // ═══ §G OWNER RULING ═════════════════════════════════════════════════════════════════════════════════════════════════════
  section("G — every capture door collects a phone field")
  const collects: Record<string, readonly string[]> = consent.CONSENT_DOOR_COLLECTS ?? {}
  const noPhone = (rec: Record<string, readonly string[]>) => Object.entries(rec).filter(([, v]) => !v.includes("phone")).map(([k]) => k)
  check(`G1 all ${Object.keys(collects).length} doors list phone among what they collect`, Object.keys(collects).length > 0 && noPhone(collects).length === 0, noPhone(collects))
  check("G POSITIVE CONTROL a door without a phone field is caught", noPhone({ a: ["name", "email"], b: ["phone"] }).join() === "a")

  check("Z zero network egress (fetch is a counted refusal)", G.__C.fetches === 0, { fetches: G.__C.fetches })

  console.log(`\n${passed} passed, ${failed} failed`)
  console.log(failed === 0 ? "WAVE159_L_PASS" : "WAVE159_L_FAIL")
  if (fails.length) for (const f of fails) console.log(`  FAILED: ${f}`)
  console.log(`BLIND SPOTS:
  - Whether a draft is legally right is not something a guard can judge. Licensed counsel's review is the only check; nothing here
    is legal advice and nothing here records an approval.
  - §B drives the template and privacy-notice rules in memory. The database twin (m959 CHECK platform_contract_templates_active_is_approved)
    and row-level security are not exercised here.
  - §C sees a path written as a literal or as quoted "legal","drafts" segments. A path assembled some other way at run time is not seen.
  - §D checks the clause map's vocabulary, owners, paths and door rows. Whether a "Present", "Missing" or "Defect" value is TRUE is this
    lane's reading at commit 55dac3d38, verified by the guard only for the door rows (D8, D9).
  - §F proves which text was submitted, not that counsel read it, and not the hash of the text a future approval will store (that text
    will have no header lines, so its hash differs by design).
  - Retrieval dates in Sources are as written; the guard does not re-fetch any source.`)
  process.exit(failed === 0 ? 0 : 1)
}

main().catch((e) => { console.error(e); console.log(`\n${passed} passed, ${failed + 1} failed`); console.log("WAVE159_L_FAIL"); process.exit(1) })
