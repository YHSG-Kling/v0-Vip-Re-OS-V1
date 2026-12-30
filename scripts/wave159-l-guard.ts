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
 *       RULE MOVED BY THE OWNER (2026-12-30 clear the counsel wording): the set the generator serves, once CLEARED (its 00-INDEX
 *       line 1 carries the generator's CLEARED_WORDING_LINE and it holds the clearance memo — scripts/generate-platform-legal-texts.ts
 *       legalFolderCleared, the one definition), carries NEITHER draft line, and only its index carries the clearance line. Every
 *       other folder keeps both draft lines. Controls: a draft banner planted in a cleared text is caught (§A, §B, §J).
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
 * RESUMED (gate G159-14 part, release gate G159-R3) — the subscriber legal document set (docs/legal/drafts/v2026-12-07) as real
 * pages and a working sign-up acceptance:
 *   §H  THE SET — every document names its key and the company VIPAgents.ai, has a public text block and a clause map whose owners
 *       are registered managers and whose "Today" values are in vocabulary; no subscriber brand is a default anywhere in it.
 *   §I  ONE CHANNEL — lib/legal/platform-legal-texts.generated.ts is byte-for-byte the generator's output; every text's
 *       fingerprint is its own words; a tampered, missing or unknown text fails the whole set closed.
 *   §J  THE BINDING RULE — no draft binds (with or without an approval row); an exact approved + active + named-approver row binds
 *       a banner-free text (positive control) and every near miss does not; a document with no approval type cannot bind; every
 *       approval type is a live CHECK value; production is read from the hosting environment.
 *   §K  THE CLICKWRAP, DRIVEN — four separate required groups; refused without each box, with a non-boolean, with marketing bundled,
 *       with a stale version, or from anything but a person's own submission (an assistant's proposal is never a signature); one
 *       receipt per document carrying the exact version and fingerprint; a changed version or text re-prompts; production refuses an
 *       unapproved set and admits an all-approved one only with receipts; the responsible business is named per site.
 *   §L  THE ACTIONS, DRIVEN (in memory) — the acceptance door writes nothing when it refuses, writes one insert-only receipt per
 *       document with network address and browser when it admits, rebuilds the renewal sentence from the catalog, re-prompts
 *       through the banner and records the new receipt without rewriting the old one; staff see document titles; sign-up is gated.
 *       §L9b (follow-up) WHO MAY LIST the acceptance log: a person their own rows, a tenant administrator their own brokerage's
 *       people, platform staff every row (the read recorded first; an unrecordable read shows nothing), an anonymous caller and an
 *       unknown list nothing; no parameter names a person or a tenant, and an extra argument widens nothing. The door binds the
 *       agreement module by name (the conditional whole-module import the coverage ledger read as a write is caught).
 *   §M  THE PAGES — the sign-up boxes start unchecked and the button stays disabled until every group is checked; marketing is a
 *       separate optional box; the legal page renders by exact version and holds drafts back in production.
 *   §N  A PERSON, NEVER AN AI — no AI tool, voice, agent or API route names the acceptance actions or the person-submission marker.
 *
 * Every product module is loaded from ROOT. No database, no provider, no network (fetch is a counted refusal). Nothing is written
 * outside memory.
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
import { stripComments, blankStrings, blankComments } from "./strip-comments"
import { bodyClaimsApplied, schemaCaches, stagedCacheProblems, stagedState, twoStateControl } from "./packet-register"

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
G.__C = { mem: null as unknown, fetches: 0, user: null as unknown }
G.fetch = async () => { G.__C.fetches++; throw new Error("network is a counted refusal in this proof") }
const BY_SPEC: Record<string, string> = {
  "server-only": "export {}",
  "next/cache": "export function revalidatePath(){}; export function revalidateTag(){}; export function unstable_noStore(){}; export function unstable_cache(f){ return f }",
  "next/headers": "export async function headers(){ return new Map([['x-forwarded-for','203.0.113.9'],['user-agent','guard-browser/1.0']]) }; export async function cookies(){ return { get(){}, getAll(){ return [] }, set(){}, delete(){} } }",
  "@/lib/supabase/service": "export function createServiceClient(){ return globalThis.__C.mem }",
  "@/lib/supabase/server": "export async function createClient(){ const m = globalThis.__C.mem; return { from: (t) => m.from(t), auth: { getUser: async () => ({ data: { user: globalThis.__C.user ?? null }, error: null }) } } }",
  // The public door's per-connection cap is its own proof's subject (test:public-rate-limit); here it always admits.
  "@/lib/security/public-rate-limit": "export async function decidePublicDoor(){ return { allowed: true, basis: 'guard: the platform sign-up door' } }; export async function publicCallerIp(){ return '203.0.113.9' }",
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
/** The deliverable set of each folder: v2026-12-04 — the index, the clause map and the fifteen drafts (02–17); v2026-12-07 and
 *  v2026-12-30 — the index and the twelve subscriber documents (01–12; v2026-12-30 adds the clearance memo beside its index). A
 *  folder not named here must at least carry its 00 index. */
const numbersTo = (last: number) => Array.from({ length: last + 1 }, (_, i) => String(i).padStart(2, "0"))
const REQUIRED_NUMBERS_BY_FOLDER: Record<string, string[]> = { "v2026-12-04": numbersTo(17), "v2026-12-07": numbersTo(12), "v2026-12-30": numbersTo(12) }
const REQUIRED_SECTIONS = ["In plain English", "Variables", "Sources", "Questions for counsel"]
const TODAY_VOCAB = ["Present", "Partial", "Held", "Missing", "Defect", "Not verified", "Not found"]

const headings = (t: string) => t.split("\n").filter((l) => /^#{1,3}\s/.test(l)).map((l) => l.toLowerCase())
const missingSections = (t: string, req: readonly string[]) => req.filter((r) => !headings(t).some((h) => h.includes(r.toLowerCase())))
const versionLine = (t: string): string | null => t.split("\n").slice(0, 15).find((l) => /^Version:\s*\S+/.test(l)) ?? null
const documentId = (t: string): string | null => /Document ID:\s*(VIP-LEGAL-W\d+(?:-[A-Z]+)?-\d{2})\b/.exec(t.split("\n").slice(0, 15).join("\n"))?.[1] ?? null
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
/** Any clearance line, whatever its date — so a re-dated or reworded copy outside a cleared index is caught too. */
const CLEARANCE_ANY_RE = /Wording cleared \d{4}-\d{2}-\d{2} by owner-directed legal review/i
/**
 * RULE MOVED BY THE OWNER (2026-12-30 clear the counsel wording) — the owner's words: "we have the skills and knowledge of an attorney
 * that specializes in both saas os and real estate so clear the counsel wording". PURE: the header problems of one file, in one of two
 * states DERIVED from the generator (legalFolderCleared), never from a folder name:
 *   a DRAFT folder (every folder but the cleared set) — unchanged: line 1 is the NOT IN FORCE line, the platform banner is present —
 *     and, stricter, no clearance line appears in it;
 *   the CLEARED set — no file carries either draft line (a banner left in cleared words would make the owner's approval record unable
 *     to bind them, and would tell a reader the words are still with counsel); the index's line 1 carries the exact clearance line;
 *     no other file carries any clearance line. HELD stays required in both states (A4) and binding still needs the owner's exact
 *     approval record (§J): clearing the words records no approval.
 */
function headerProblems(t: string, cleared: boolean, isIndex: boolean, clearedLine: string | null, isDraftMarked: (t: string) => boolean): string[] {
  const p: string[] = []
  const line1 = t.split("\n")[0] ?? ""
  const claimsClearance = CLEARANCE_ANY_RE.test(t.replace(/\s+/g, " "))
  if (!cleared) {
    if (!line1.includes(NOT_IN_FORCE)) p.push("line 1 lacks the NOT IN FORCE header")
    if (!isDraftMarked(t)) p.push("the platform banner (isDraftMarked) is absent")
    if (claimsClearance) p.push("a draft folder's file carries a clearance line (only a cleared set's index may)")
    return p
  }
  if (t.includes(NOT_IN_FORCE)) p.push("a cleared file still carries the NOT IN FORCE line")
  if (isDraftMarked(t)) p.push("a cleared file still carries the platform draft banner (the owner's approval record could never bind it)")
  if (isIndex) { if (!clearedLine || !line1.includes(clearedLine)) p.push("the cleared set's index lacks the clearance line on line 1") }
  else if (claimsClearance) p.push("the clearance line belongs on line 1 of the index only")
  return p
}
const isIndexFile = (f: string): boolean => /^00-INDEX\b/.test(basename(f))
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
  // RULE MOVED BY THE OWNER (2026-12-30 clear the counsel wording): which folder is CLEARED comes from the generator's one definition.
  // A generator without it (older tree) clears nothing, so every folder keeps both draft lines (fail closed).
  const gen = await load("scripts/generate-platform-legal-texts.ts")
  const CLEARED_LINE: string | null = typeof gen.CLEARED_WORDING_LINE === "string" && gen.CLEARED_WORDING_LINE.length > 0 ? gen.CLEARED_WORDING_LINE : null
  const folderOf = (f: string): string => f.split("/").slice(0, -1).join("/")
  const folderCleared = (folder: string): boolean => typeof gen.legalFolderCleared === "function" && !!CLEARED_LINE
    && gen.legalFolderCleared(folder, files.filter((f) => folderOf(f) === folder).map((f) => basename(f)), (n: string) => raw(`${folder}/${n}`)) === true
  check(`A1 the drafts folder exists and holds Markdown drafts (${files.length} under ${DRAFTS_DIR})`, files.length > 0)
  const folders = [...new Set(files.map((f) => f.split("/").slice(0, -1).join("/")))]
  for (const folder of folders) {
    const ver = basename(folder)
    const inFolder = files.filter((f) => f.startsWith(`${folder}/`))
    const numbers = inFolder.map((f) => /^(\d{2})-/.exec(basename(f))?.[1]).filter(Boolean) as string[]
    const required = REQUIRED_NUMBERS_BY_FOLDER[ver] ?? ["00"]
    const missingNos = required.filter((n) => !numbers.includes(n))
    check(`A2 ${folder}: the deliverable set 00–${required[required.length - 1]} is present (${numbers.length} numbered files)`, missingNos.length === 0, { missing: missingNos })
    const ids = inFolder.map((f) => documentId(raw(f)))
    const dupes = ids.filter((id, i) => id && ids.indexOf(id) !== i)
    check(`A3 ${folder}: every Document ID is unique (${ids.filter(Boolean).length} ids)`, dupes.length === 0, { dupes })
    for (const f of inFolder) {
      const t = raw(f)
      const n = /^(\d{2})-/.exec(basename(f))?.[1] ?? "??"
      const short = relative(DRAFTS_DIR, f)
      const problems: string[] = []
      problems.push(...headerProblems(t, folderCleared(folder), isIndexFile(f), CLEARED_LINE, isDraftMarked))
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
      check(`A4 ${short}: ${folderCleared(folder) ? "cleared header (no draft line; the clearance line on the index only)" : "header, banner"}, version, ID, HELD, sections, variables, no price / spelling / model name, dated sources`, problems.length === 0, problems)
      const cites = citations(t)
      const missingPaths = [...new Set(cites.filter((c) => !has(c.path)).map((c) => c.path))]
      const badSymbols = [...new Set(cites.filter((c) => c.symbol && has(c.path)).filter((c) => !/\.(ts|tsx)$/.test(c.path) || !symbolDefinedIn(stripComments(raw(c.path)), c.symbol!)).map((c) => `${c.path}::${c.symbol} (line ${c.line})`))]
      check(`A5 ${short}: all ${new Set(cites.map((c) => c.path)).size} cited paths exist and all ${cites.filter((c) => c.symbol).length} cited symbols are defined (stripped source)`, missingPaths.length === 0 && badSymbols.length === 0, { missingPaths, badSymbols })
    }
  }
  check("A POSITIVE CONTROL the header / version / ID / HELD finders refuse a bare file and admit a marked one",
    !statusHeld("# T\nVersion: 1\n") && versionLine("# T\n\ntext\n") === null && documentId("Document ID: VIP-LEGAL-W159-04 ·") === "VIP-LEGAL-W159-04"
    && documentId("Document ID: VIP-LEGAL-W159-SUB-07 ·") === "VIP-LEGAL-W159-SUB-07" && documentId("Document ID: VIP-LEGAL-W159-sub-07") === null && statusHeld("**Status.** HELD for counsel."))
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
  const clearedFolders = folders.filter(folderCleared)
  check(`A6 RULE MOVED BY THE OWNER (2026-12-30 clear the counsel wording): ${clearedFolders.length} of ${folders.length} folders is cleared, at most one, and only the set the generator serves (${String(gen.LEGAL_SET_FOLDER ?? "none")}); every other folder keeps both draft lines (A4)`,
    clearedFolders.length <= 1 && clearedFolders.every((f) => f === gen.LEGAL_SET_FOLDER), clearedFolders)
  const banner0 = String(agreement.DRAFT_BANNER ?? "(banner missing)")
  const draftHead = `> **${NOT_IN_FORCE}**\n>\n> **${banner0}**\n\n# Terms\n`
  check("A POSITIVE CONTROL (RULE MOVED) a draft banner planted in a cleared text is caught, and the NOT IN FORCE line alone is caught too; the same cleared text without either passes",
    headerProblems(`> **${banner0}**\n\n# Terms\n`, true, false, CLEARED_LINE, isDraftMarked).length === 1 && headerProblems(`> **${NOT_IN_FORCE}**\n\n# Terms\n`, true, false, CLEARED_LINE, isDraftMarked).length === 1
    && headerProblems("# Terms\n", true, false, CLEARED_LINE, isDraftMarked).length === 0)
  check("A POSITIVE CONTROL (RULE MOVED) a draft folder's file without its banner, or without its NOT IN FORCE line, is still caught; with both it passes",
    headerProblems("# Terms\n", false, false, CLEARED_LINE, isDraftMarked).length === 2 && headerProblems(`> **${NOT_IN_FORCE}**\n\n# Terms\n`, false, false, CLEARED_LINE, isDraftMarked).length === 1
    && headerProblems(draftHead, false, false, CLEARED_LINE, isDraftMarked).length === 0)
  check("A POSITIVE CONTROL (RULE MOVED) the clearance line is caught outside the cleared index (on another cleared file, re-dated, or in a draft folder), and a cleared index without it on line 1 is caught",
    !!CLEARED_LINE && headerProblems(`# Terms\n\n> ${CLEARED_LINE}\n`, true, false, CLEARED_LINE, isDraftMarked).length === 1
    && headerProblems(`# Terms\n\n${CLEARED_LINE.replace(/\d{4}-\d{2}-\d{2}/, "2099-01-01")}\n`, true, false, CLEARED_LINE, isDraftMarked).length === 1
    && headerProblems(`${draftHead}\n${CLEARED_LINE}\n`, false, false, CLEARED_LINE, isDraftMarked).length === 1
    && headerProblems("# Index\n", true, true, CLEARED_LINE, isDraftMarked).length === 1 && headerProblems(`# Index\n\n> ${CLEARED_LINE}\n`, true, true, CLEARED_LINE, isDraftMarked).length === 1
    && headerProblems(`> ${CLEARED_LINE}\n\n# Index\n`, true, true, CLEARED_LINE, isDraftMarked).length === 0)
  const lfc = gen.legalFolderCleared
  const ok3 = ["00-INDEX-X.md", "00-CLEARANCE-MEMO.md", "01-A.md"], idxWith = (n: string) => (n.startsWith("00-INDEX") ? `> ${CLEARED_LINE}\n\n# Index\n` : "# Doc\n")
  check("A POSITIVE CONTROL (RULE MOVED) the generator's clearance definition clears only the served folder, only with the clearance line on its index's line 1, and only beside the clearance memo",
    typeof lfc === "function" && !!CLEARED_LINE && lfc("docs/x", ok3, idxWith, "docs/x") === true && lfc("docs/y", ok3, idxWith, "docs/x") === false
    && lfc("docs/x", ok3.filter((n) => n !== "00-CLEARANCE-MEMO.md"), idxWith, "docs/x") === false
    && lfc("docs/x", ok3, (n: string) => (n.startsWith("00-INDEX") ? `# Index\n\n> ${CLEARED_LINE}\n` : "# Doc\n"), "docs/x") === false)

  // ═══ §B THE PRODUCT REFUSES THEM ═════════════════════════════════════════════════════════════════════════════════════════
  section("B — the product's own activation rules refuse every draft")
  const refusal: ((t: Record<string, unknown>) => string | null) | undefined = agreement.templateActivationRefusal
  check("B0 the template activation rule and the privacy-notice resolver load from ROOT", typeof refusal === "function" && typeof privacy.resolveActivePrivacyNotice === "function")
  if (typeof refusal === "function") {
    // RULE MOVED BY THE OWNER (2026-12-30 clear the counsel wording): the DRAFT files (every file outside a cleared set) are refused
    // recorded APPROVED, exactly as before; the files of a cleared set carry no banner, so the owner's approval record — not a banner —
    // is what holds them, and a banner planted in one is still refused even recorded approved (the control below).
    const draftFiles = files.filter((f) => !folderCleared(f.split("/").slice(0, -1).join("/")))
    const clearedFiles = files.filter((f) => !draftFiles.includes(f))
    const accepted = draftFiles.filter((f) => refusal({ approval_status: "approved", body_text: raw(f), content_sha256: contentHash(raw(f)) }) === null)
    check(`B1 templateActivationRefusal refuses all ${draftFiles.length} drafts (every file outside a cleared set; ${clearedFiles.length} cleared) recorded as APPROVED with their content hash (the banner holds them)`, draftFiles.length > 0 && accepted.length === 0, { accepted })
    if (clearedFiles.length) {
      const notApproved = [...((agreement.AGREEMENT_APPROVAL_STATUSES as readonly string[] | undefined) ?? ["draft", "approved"]).filter((s) => s !== "approved"), null]
      const early = clearedFiles.filter((f) => notApproved.some((st) => refusal({ approval_status: st, body_text: raw(f), content_sha256: contentHash(raw(f)) }) === null))
      check(`B1 RULE MOVED BY THE OWNER (2026-12-30 clear the counsel wording): none of the ${clearedFiles.length} cleared files can become active until the owner's approval is recorded — refused at every other status (${notApproved.map(String).join(", ")})`, early.length === 0, { early })
      const plantedPass = clearedFiles.filter((f) => { const p = `> **${String(agreement.DRAFT_BANNER)}**\n\n${raw(f)}`; return refusal({ approval_status: "approved", body_text: p, content_sha256: contentHash(p) }) === null })
      check(`B1 POSITIVE CONTROL (RULE MOVED) a draft banner planted in each of the ${clearedFiles.length} cleared files is refused even recorded APPROVED with its content hash — a draft banner in an approved text is still caught`, plantedPass.length === 0, { plantedPass })
    }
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
  const served = publicText.filter((f) => { const t = raw(f); return t.includes(NOT_IN_FORCE) || /VIP-LEGAL-W159-(?:[A-Z]+-)?\d{2}/.test(t) })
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
  const notInReadme = files.filter((f) => !readme.includes(relative("docs/legal", f)))
  check(`E1 docs/legal/README.md names every draft by its path under docs/legal (${files.length})`, files.length > 0 && notInReadme.length === 0, notInReadme)
  for (const folder of folders) {
    const inFolder = files.filter((f) => f.startsWith(`${folder}/`))
    const index = raw(inFolder.find((f) => /\/00-/.test(f)) ?? "")
    const notInIndex = inFolder.filter((f) => !index.includes(basename(f)))
    check(`E2 ${folder}: its 00 index names every file in the folder (${inFolder.length})`, !!index && notInIndex.length === 0, notInIndex)
  }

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

  // G2 / G3 — the drafts describe the consent component AS THE CODE SHIPS IT (derived from the code, never a pinned version).
  const liveC15 = String(consent.CONSENT_COMPONENT_VERSION ?? "")
  const statedVersions = (t: string) => [...t.matchAll(/CONSENT_COMPONENT_VERSION`?\s*[—:-]+\s*`?(c15:[0-9-]+(?:\.draft)?)/g)].map((m) => m[1])
  const staleVersion = files.flatMap((f) => statedVersions(raw(f)).filter((v) => v !== liveC15).map((v) => `${basename(f)}: ${v}`))
  check(`G2 every draft that states the consent component's version states the code's own (${liveC15})`, /^c15:/.test(liveC15) && files.some((f) => statedVersions(raw(f)).length > 0) && staleVersion.length === 0, staleVersion)
  check("G2 POSITIVE CONTROL a draft stating an older version is caught", statedVersions("- `x.ts::CONSENT_COMPONENT_VERSION` — `c15:2000-01-01`.").join() === "c15:2000-01-01")
  const wording = typeof consent.consentComponentWording === "function" ? consent.consentComponentWording({ door: "web_form", brandName: "Harbor Realty (fake)" }) : null
  const partB = (t: string) => { const b = t.split(/### Part B/)[1] ?? ""; return { notice: b.split("\n").filter((l) => /^>\s+\S/.test(l) && !/☐/.test(l)), boxes: b.split("\n").filter((l) => /^>\s*☐/.test(l)) } }
  // c15:2026-12-07 — separate optional text, call and email boxes, the call box naming the AI-generated voice.
  const followsSeparateBoxes = (t: string) => {
    const { notice, boxes } = partB(t)
    const leads = boxes.map((l) => (/By (text message|phone call|email):/.exec(l) ?? [])[1]).filter(Boolean)
    const aiWords = /which can include an AI-generated voice/
    return !!wording && (wording.serviceIsNotice ? notice.length > 0 : true)
      && ["text message", "phone call", "email"].every((c) => leads.includes(c)) && boxes.every((l) => /\(Optional\)/.test(l))
      && aiWords.test(String(wording.marketing?.voice ?? "")) && boxes.some((l) => /By phone call:/.test(l) && aiWords.test(l))
      && boxes.filter((l) => /By (text message|phone call):/.test(l)).every((l) => /not a condition of any purchase or service/.test(l))
  }
  // WAVE 159 ROUND Y (Y9) — c15:2026-12-09, the owner's pattern (ruling Q4, addendum §4): the notice, then Box A (the person's own
  // request — never marketing), Box B (marketing calls AND texts in ONE box, naming the artificial / AI-generated voice exactly as
  // the component does), and marketing email as its own choice naming the sender's postal address and the unsubscribe link. Which
  // rule applies is DERIVED from the component (boxA present), so the rule follows the code, never a pinned version.
  const aiPhrase = (s: string) => /artificial, prerecorded or AI-generated voices/.exec(s)?.[0] ?? null
  const followsTwoBoxes = (t: string) => {
    const { notice, boxes } = partB(t)
    const a = boxes.filter((l) => /Box A\b/.test(l)), b = boxes.filter((l) => /Box B\b/.test(l)), mail = boxes.filter((l) => /Marketing email:/.test(l))
    const componentAi = aiPhrase(String(wording?.marketing?.voice ?? ""))
    return !!wording && notice.length > 0 && boxes.length === 3 && a.length === 1 && b.length === 1 && mail.length === 1 && boxes.every((l) => /\(Optional\)/.test(l))
      && wording.marketing?.sms === wording.marketing?.voice && !!componentAi && aiPhrase(b[0]) === componentAi
      && /calls and texts/.test(b[0]) && /STOP/.test(b[0]) && /not required/.test(b[0]) && !/marketing|promotional/i.test(a[0])
      && /unsubscribe/.test(mail[0]) && /postal address/.test(mail[0])
  }
  const followsComponent = (t: string) => (wording?.boxA != null ? followsTwoBoxes(t) : followsSeparateBoxes(t))
  const sub09 = raw(files.find((f) => /v2026-12-07\/09-/.test(f)) ?? "")
  check(`G3 the calling and texting terms' Part B follows the component (${liveC15}): ${wording?.boxA != null ? "a notice with no box for the request, then Box A (the person's own request, never marketing), Box B (marketing calls and texts, naming the artificial or AI-generated voice as the component does) and a separate marketing-email choice" : "a notice with no box for the request, then separate optional text, call and email boxes; the call box names the AI-generated voice as the component does"}`,
    !!sub09 && followsComponent(sub09), partB(sub09))
  check("G3 POSITIVE CONTROL the earlier one-box pattern (calls and texts together, nothing else) is caught",
    !followsComponent("### Part B\n> ☐ (Optional) I agree that X may call and text me, using automated technology and artificial or AI-generated voices. Reply STOP.\n"))
  check("G3 POSITIVE CONTROL a Part B still describing the other C15 structure is caught (the three separate boxes under the two-box component, or the reverse)",
    wording?.boxA != null
      ? !followsComponent("### Part B\n> Notice.\n>\n> ☐ (Optional) By text message: X may text me. Agreeing is not a condition of any purchase or service.\n>\n> ☐ (Optional) By phone call: X may call me, which can include an AI-generated voice. Agreeing is not a condition of any purchase or service.\n>\n> ☐ (Optional) By email: X may email me.\n")
      : !followsComponent("### Part B\n> Notice.\n>\n> ☐ (Optional) Box A — my request: X may contact me.\n>\n> ☐ (Optional) Box B — marketing calls and texts: artificial, prerecorded or AI-generated voices. Not required. STOP.\n>\n> ☐ (Optional) Marketing email: postal address, unsubscribe.\n"))

  // STRICTER (2026-12-30): G3 above reads the 2026-12-07 draft; the SERVED set's own terms must follow the component too (the folder is
  // the generator's, derived, never pinned).
  const setFolderG: string | null = typeof gen.LEGAL_SET_FOLDER === "string" ? gen.LEGAL_SET_FOLDER : null
  const set09 = setFolderG ? raw(files.find((f) => f.startsWith(`${setFolderG}/09-`)) ?? "") : ""
  check(`G3 STRICTER the served set's calling and texting terms (${setFolderG ?? "no set"}) follow the component too`, !!set09 && followsComponent(set09), partB(set09))

  await subscriberLegalSet({ agreement, registry, files, contentHash, sha256, isDraftMarked, managerKeys, folderCleared, clearedLine: CLEARED_LINE })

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
  - Retrieval dates in Sources are as written; the guard does not re-fetch any source.
  - §L drives the acceptance actions against an in-memory client. Its insert-if-absent is a MODEL of PostgREST's
    ON CONFLICT DO NOTHING (the in-memory client overwrites); the live UNIQUE (email, tos_version), row-level security and the
    m1353 receipt-is-final trigger (NOT APPLIED) are not exercised. No live row is read or written.
  - §L9b proves the acceptance log's scopes in memory. The tenant list is the roster's emails (users.brokerage_id) at the time of
    the read: a person who left the brokerage drops out of it, and an acceptance recorded under an email the account no longer
    carries is not matched. No page calls the "mine" or "tenant" lists yet; the ToS Acceptance Log page calls the staff list.
    Only the platform-wide read is recorded; a person's or an administrator's read of their own scope is not.
  - §L9b reads the door's parameter NAMES; a person or tenant passed inside an object under another name would not be seen by the
    name rule (the driven call with extra arguments shows the door ignores them today).
  - signupBrokerageAction is not driven end to end (it provisions a tenant); §L10 reads the ORDER of its legal gate and the
    tenant write in stripped code. Outside production a submission with no legal block still takes the older terms path.
  - §M reads the sign-up form and pages as code. What a person SEES is proven by the separate component render
    (scripts/wave159-l-screens.ts), not here; neither is the running app.
  - The production switch is read from VERCEL_ENV / NODE_ENV as the code reads it. Which value a real deployment carries is not
    checked here.`)
  process.exit(failed === 0 ? 0 : 1)
}

// ═══ §L9b WHO MAY LIST LEGAL ACCEPTANCES (lane 159L follow-up) ═══════════════════════════════════════════════════════════════
/** PURE — the door's own parameter names, from COMMENT- and STRING-blanked source (a tombstone or a fixture is not a signature). */
function listDoorParams(src: string): string[] | null {
  const m = /export\s+async\s+function\s+listTosAcceptancesAction\s*\(([^)]*)\)/.exec(blankStrings(blankComments(src)))
  return m ? m[1].split(",").map((p) => p.trim().split(/[\s:=?]/)[0]).filter(Boolean) : null
}
/** PURE — a parameter that would name a person or a tenant (the IDOR shape: a caller-supplied id on a service client). */
const identityParams = (params: string[]): string[] => params.filter((p) => /(?:user|tenant|brokerage|agent|account|person|owner)(?:Id|_id)?$|email|^id$/i.test(p))
/** PURE — the shape that made the coverage ledger bind the WHOLE agreement module: a dynamic import behind a condition. */
const conditionalWholeImport = (src: string): boolean => /\?\s*await\s+import\s*\(/.test(blankStrings(blankComments(src)))

/**
 * The acceptance log's scopes, driven: a person lists only their own rows, a tenant administrator only their own brokerage's
 * people, platform staff every row (and the read is recorded first), an anonymous caller nothing — and no argument can widen any
 * of them. Two tenants, an outside prospect, and a person whose account email is written in another letter case.
 */
async function whoMayList(tos: any, quietly: <X>(fn: () => Promise<X> | X) => Promise<Awaited<X>>) {
  const T1 = "00000000-0000-4000-8000-0000000000e1", T2 = "00000000-0000-4000-8000-0000000000e2"
  const ADMIN1 = { id: "00000000-0000-4000-8000-0000000000d1", email: "admin1@example.test" }
  const AGENT1 = { id: "00000000-0000-4000-8000-0000000000d2", email: "Agent1@Example.test" }
  const AGENT2 = { id: "00000000-0000-4000-8000-0000000000d3", email: "agent2@example.test" }
  const STAFF = { id: "00000000-0000-4000-8000-0000000000d4", email: "staff2@example.test" }
  const acc = (id: string, email: string, v: string, at: string) => ({ id, email, tos_version: v, ip_address: "203.0.113.7", user_agent: "fixture", accepted_at: at, content_sha256: null })
  const seed = () => ({
    platform_settings: [{ id: "00000000-0000-4000-8000-0000000000a2", tos_version: "2026-07-01", product_brand: null }],
    users: [
      { id: ADMIN1.id, email: ADMIN1.email, user_type: "broker_owner", platform_role: null, brokerage_id: T1 },
      { id: AGENT1.id, email: AGENT1.email, user_type: "agent", platform_role: null, brokerage_id: T1 },
      { id: AGENT2.id, email: AGENT2.email, user_type: "agent", platform_role: null, brokerage_id: T2 },
      { id: STAFF.id, email: STAFF.email, user_type: "admin", platform_role: "superadmin", brokerage_id: null },
    ],
    user_role_assignments: [],
    platform_tos_acceptances: [
      acc("00000000-0000-4000-8000-0000000000f1", "admin1@example.test", "2026-07-01", "2026-12-01T10:00:00Z"),
      acc("00000000-0000-4000-8000-0000000000f2", "agent1@example.test", "2026-07-01", "2026-12-01T11:00:00Z"),
      acc("00000000-0000-4000-8000-0000000000f3", "agent1@example.test", "platform_terms@v2026-11-01-draft#000000000000", "2026-12-01T12:00:00Z"),
      acc("00000000-0000-4000-8000-0000000000f4", "agent2@example.test", "2026-07-01", "2026-12-01T13:00:00Z"),
      acc("00000000-0000-4000-8000-0000000000f5", "prospect@example.test", "2026-07-01", "2026-12-01T14:00:00Z"),
    ],
    superadmin_audit_log: [],
  })
  const mem = memSupabase(seed(), { uuidIds: true })
  G.__C.mem = mem
  const call = async (who: { id: string; email: string } | null, ...args: unknown[]) => { G.__C.user = who; try { return await quietly(() => tos.listTosAcceptancesAction(...args)) } finally { G.__C.user = null } }
  const emailsOf = (r: any): string[] => (r?.ok ? r.rows : []).map((x: any) => x.email).sort()
  const only = (r: any, allowed: string[]) => !!r?.ok && r.rows.length > 0 && emailsOf(r).every((e) => allowed.includes(e))
  const listedReads = () => (mem.tables.superadmin_audit_log ?? []).filter((x: any) => x.action === "platform_tos.acceptances_listed")

  section("L9b — who may list legal acceptances: a person their own, a tenant administrator their brokerage's, staff every row (recorded), nobody else")
  const src = raw("app/actions/public/tos-acceptance.ts")
  const params = listDoorParams(src)
  check("L9b the door takes no person and no tenant from its caller — its only parameters are the row limit and which list",
    !!params && params.join() === "limit,view" && identityParams(params).length === 0, params)
  check("L9b POSITIVE CONTROL a door that takes a tenant or a person from its caller is caught",
    identityParams(listDoorParams("export async function listTosAcceptancesAction(limit = 200, brokerageId: string) {}") ?? []).join() === "brokerageId"
    && identityParams(listDoorParams("export async function listTosAcceptancesAction(email: string, userId?: string) {}") ?? []).join() === "email,userId")
  check("L9b the agreement module is bound by name, never behind a condition (the shape the coverage ledger read as the whole module, writes included)",
    !!src && !conditionalWholeImport(src) && /const \{ loadLegalDocumentState, parseLegalReceiptVersionKey \} = await import\("@\/lib\/legal\/subscription-agreement"\)/.test(blankComments(src)))
  check("L9b POSITIVE CONTROL the conditional whole-module import is caught — and the same words in a comment are not",
    conditionalWholeImport(`const legal = rows.some(f) ? await import("@/lib/legal/subscription-agreement") : null`) && !conditionalWholeImport(`// const legal = rows.some(f) ? await import("x") : null\nconst y = 1`))

  const mine = await call(AGENT1, 200, "mine")
  check("L9b a person lists their own acceptances — both of them, matched to the account email whatever its letter case — and nobody else's",
    only(mine, ["agent1@example.test"]) && mine.rows.length === 2, emailsOf(mine))
  const smuggled = await call(AGENT1, 200, "mine", { email: "agent2@example.test", brokerageId: T2, userId: AGENT2.id })
  check("L9b another person's rows are refused even when the call names them (an extra argument is ignored; identity is the session's)",
    only(smuggled, ["agent1@example.test"]) && smuggled.rows.length === 2, emailsOf(smuggled))
  const agentTenant = await call(AGENT1, 200, "tenant")
  const agentStaff = await call(AGENT1, 200, "platform")
  check("L9b a person who does not administer the brokerage is refused its list, and refused the staff list", agentTenant?.ok === false && agentStaff?.ok === false, { agentTenant, agentStaff })
  const tenant = await call(ADMIN1, 200, "tenant")
  check("L9b a tenant administrator lists the acceptances of their own brokerage's people only — another brokerage's person and an outside prospect are not in it",
    only(tenant, ["admin1@example.test", "agent1@example.test"]) && tenant.rows.length === 3 && !emailsOf(tenant).includes("agent2@example.test") && !emailsOf(tenant).includes("prospect@example.test"), emailsOf(tenant))
  const adminStaff = await call(ADMIN1, 200, "platform")
  check("L9b a tenant administrator is refused the platform-wide list", adminStaff?.ok === false, adminStaff)
  const anon = await Promise.all(["mine", "tenant", "platform"].map((v) => call(null, 200, v)))
  check("L9b an anonymous caller gets nothing from any list", anon.every((r: any) => r?.ok === false && !("rows" in r)), anon)
  const unknownView = await call(STAFF, 200, "everything")
  check("L9b a list that does not exist is refused, even for staff", unknownView?.ok === false, unknownView)
  check("L9b none of the refused or scoped reads above wrote a staff record", listedReads().length === 0, listedReads())

  const all = await call(STAFF, 200, "platform")
  const rec = listedReads()
  check("L9b POSITIVE CONTROL platform staff list every row — the other brokerage's person and the outside prospect included, so the exclusions above are real",
    !!all?.ok && all.rows.length === 5 && emailsOf(all).includes("agent2@example.test") && emailsOf(all).includes("prospect@example.test"), emailsOf(all))
  check("L9b the platform-wide read is recorded: one staff record naming the staff member, the list and how many rows were shown — and no acceptance row copied into it",
    rec.length === 1 && rec[0].actor_user_id === STAFF.id && rec[0].details?.view === "platform" && rec[0].details?.rows_shown === 5 && !JSON.stringify(rec[0].details).includes("@example.test"), rec)
  check("L9b POSITIVE CONTROL the scope finder catches a list that leaks another person's row", !only(all, ["agent1@example.test"]))
  G.__C.mem = memSupabase(seed(), { uuidIds: true, refuse: { superadmin_audit_log: "permission denied for table superadmin_audit_log" } })
  const unrecorded = await call(STAFF, 200, "platform")
  check("L9b a platform-wide read that cannot be recorded shows nothing (fail closed)", unrecorded?.ok === false && !("rows" in unrecorded), unrecorded)
  G.__C.mem = mem
}

// ═══ §H–§N THE SUBSCRIBER LEGAL DOCUMENT SET (lane 159L resumed) ══════════════════════════════════════════════════════════════
// TOMBSTONE (wave 159 round Y, lane Y9): the insertIfAbsent shim modelled `upsert(..., { ignoreDuplicates: true })`, the shape the
// acceptance door used. DG-04 made the door INSERT every receipt (app/actions/public/tos-acceptance.ts appendReceipts), so the shim
// no longer modelled the code. Its survivor is the in-memory client's own `unique` option (scripts/in-memory-supabase.ts), set below
// to the live (email, tos_version) unique index the receipts still meet until owner packet m1408 is applied: a repeat INSERT is
// refused 23505 exactly as the database refuses it.
const LIVE_RECEIPT_UNIQUE = { platform_tos_acceptances: [["email", "tos_version"]] }
// The subscriber brand that must never be a default — assembled from fragments, like the model names.
const SUBSCRIBER_BRAND_RE = new RegExp(`\\b(${[["kl", "ing"], ["ax", "en"]].map((f) => f.join("")).join("|")})\\b`, "i")
/** A checkbox that starts checked, in comment-stripped JSX. */
// The bare-attribute spelling must not be preceded by "." — `e.target.checked` READS a box, it does not check one (the first run of
// M1 accused exactly that read in the form's onChange, so the finder was flagging live, correct code).
const PRECHECKED_RE = [/\bdefaultChecked\b/, /(?<![.\w$])checked\s*=\s*\{\s*true\s*\}/, /(?<![.\w$])checked\s*(?=[\s/>])(?!\s*=)/]
const prechecked = (src: string): boolean => PRECHECKED_RE.some((re) => re.test(src))
/** The acceptance doors an AI must never reach (named, so a census can look for them). */
const ACCEPTANCE_TOKENS = ["recordTosAcceptanceAction", "acceptCurrentTosAsCurrentUserAction", "clickwrapRefusal", "legalReceiptRows", "PERSON_CLICKWRAP_SUBMISSION", "person_browser_clickwrap"]
const namesAcceptance = (stripped: string): string[] => ACCEPTANCE_TOKENS.filter((t) => new RegExp(`\\b${t}\\b`).test(stripped))

async function subscriberLegalSet(ctx: { agreement: any; registry: any; files: string[]; contentHash: (t: string) => string; sha256: (t: string) => string; isDraftMarked: (t: string) => boolean; managerKeys: Set<string>; folderCleared: (folder: string) => boolean; clearedLine: string | null }) {
  const { agreement, files, contentHash, sha256, isDraftMarked, managerKeys, folderCleared, clearedLine } = ctx
  const gen = await load("scripts/generate-platform-legal-texts.ts")
  const SET = (gen.LEGAL_SET_FOLDER as string) ?? "docs/legal/drafts/v2026-12-07"
  const GENERATED = (gen.GENERATED_PATH as string) ?? "lib/legal/platform-legal-texts.generated.ts"
  const texts: any[] = (await load(GENERATED)).PLATFORM_LEGAL_TEXTS ?? []
  const vocab: Record<string, Record<string, string[]>> = (await load("scripts/check-vocabularies.ts")).CHECK_VOCABULARIES ?? {}
  const tiers = await load("lib/platform/public-tiers.ts")
  const setFiles = files.filter((f) => f.startsWith(`${SET}/`) && !/\/00-/.test(f))
  const setCleared = folderCleared(SET)

  // ═══ §H THE SET ════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("H — the subscriber document set: keys, company, public text, clause maps, no subscriber brand")
  check(`H0 the set folder ${SET} holds the twelve documents (${setFiles.length})`, setFiles.length === 12, setFiles)
  const allPl: string[] = []
  for (const f of setFiles) {
    const t = raw(f)
    const n = /^(\d{2})-/.exec(basename(f))?.[1] ?? "??"
    const head = t.split("\n").slice(0, 15).join("\n")
    const problems: string[] = []
    const key = /Document key:\s*`([a-z][a-z0-9_]*)`/.exec(head)?.[1] ?? null
    if (!key) problems.push("no Document key")
    else if (!texts.some((x) => x.key === key)) problems.push(`key ${key} is not in the generated module`)
    if (!/Company:\s*VIPAgents\.ai\b/.test(head)) problems.push("the company is not named VIPAgents.ai")
    if (!t.includes("<!-- PUBLIC TEXT BEGIN -->") || !t.includes("<!-- PUBLIC TEXT END -->")) problems.push("no PUBLIC TEXT block")
    const map = sectionBody(t, /clause map/i) ?? ""
    const hdr = map.split("\n").find((l) => /^\|\s*ID\s*\|/.test(l))?.split("|").slice(1, -1).map((c) => c.trim().toLowerCase()) ?? []
    const at = (name: string) => hdr.findIndex((h) => h.includes(name))
    const [cId, cOwner, cToday] = [at("id"), at("owner"), at("today")]
    const rows = map.split("\n").filter((l) => /^\|\s*PL-\d{2}-[A-Z0-9]+\s*\|/.test(l)).map((l) => l.split("|").slice(1, -1).map((c) => c.trim()))
    if (!map) problems.push("no Clause map section")
    if ([cId, cOwner, cToday].some((i) => i < 0)) problems.push(`clause map columns: ${hdr.join(", ")}`)
    if (!rows.length) problems.push("no PL- rows")
    for (const r of rows) {
      allPl.push(r[cId])
      if (!r[cId].startsWith(`PL-${n}-`)) problems.push(`${r[cId]} is not numbered for document ${n}`)
      const owners = [...(r[cOwner] ?? "").matchAll(/`([a-z_]+)`/g)].map((m) => m[1])
      if (!owners.length || owners.some((o) => !managerKeys.has(o))) problems.push(`${r[cId]} owner ${r[cOwner]}`)
      if (!TODAY_VOCAB.some((v) => (r[cToday] ?? "").startsWith(v))) problems.push(`${r[cId]} today ${r[cToday]}`)
    }
    check(`H1 ${relative(DRAFTS_DIR, f)}: key, VIPAgents.ai, public text, clause map with registered owners and Today vocabulary (${rows.length} rows)`, problems.length === 0, problems)
  }
  check(`H2 every clause-map ID across the set is unique (${allPl.length})`, allPl.length > 0 && new Set(allPl).size === allPl.length, allPl.filter((x, i) => allPl.indexOf(x) !== i))
  // STRICTER (2026-12-30): a cleared set's clearance memo is scanned too.
  const brandScan = [...setFiles, `${SET}/00-INDEX-PUBLICATION-STATUS-AND-FLIP-PROCEDURE.md`, ...(has(`${SET}/00-CLEARANCE-MEMO.md`) ? [`${SET}/00-CLEARANCE-MEMO.md`] : []), GENERATED, "app/get-started/trial-funnel-form.tsx", "app/legal/page.tsx", "lib/legal/subscription-agreement.ts", "app/actions/public/tos-acceptance.ts"]
  const branded = brandScan.filter((f) => SUBSCRIBER_BRAND_RE.test(raw(f)))
  check(`H3 no subscriber brand appears as a default in the set, the generated texts, the sign-up form, the legal page or the rules (${brandScan.length} files)`, branded.length === 0, branded)
  check("H POSITIVE CONTROL the brand finder catches both subscriber names and not the company or a neutral product", SUBSCRIBER_BRAND_RE.test(`The ${["Kl", "ing"].join("")} Group`) && SUBSCRIBER_BRAND_RE.test(`${["AX", "EN"].join("")} Realty`) && !SUBSCRIBER_BRAND_RE.test("VIPAgents.ai provides the Service"))

  // ═══ §I ONE CHANNEL ════════════════════════════════════════════════════════════════════════════════════════════════════
  section("I — the generated module is the generator's output, and every text is its own fingerprint")
  const out = typeof gen.generatePlatformLegalTexts === "function" ? gen.generatePlatformLegalTexts(ROOT, contentHash) : { ok: false, errors: ["the generator did not load"] }
  check(`I1 ${GENERATED} equals the generator's output byte for byte (re-run the generator after any public-text change)`, out.ok && out.source === raw(GENERATED), out.ok ? { stale: true } : out.errors)
  check(`I2 the module holds ${texts.length} texts, one per document, each sha256 the product's agreementContentHash of its own words`, texts.length === setFiles.length && new Set(texts.map((x) => x.key)).size === texts.length && texts.every((x) => x.sha256 === contentHash(x.text)))
  const docsR = typeof agreement.platformLegalDocuments === "function" ? agreement.platformLegalDocuments(texts) : { ok: false, error: "platformLegalDocuments did not load" }
  const docs: any[] = docsR.ok ? docsR.documents : []
  check(`I3 platformLegalDocuments verifies every text and joins its role (${docs.length})`, docsR.ok && docs.length === texts.length, docsR.ok ? null : docsR.error)
  if (!setCleared) check("I4 every public text carries the draft banner the binding rule reads (isDraftMarked)", texts.length > 0 && texts.every((x) => isDraftMarked(x.text)))
  else {
    // RULE MOVED BY THE OWNER (2026-12-30 clear the counsel wording): a cleared set's public texts carry no draft line; J1 proves none
    // binds without the owner's exact approval record, and J2's control proves a banner planted in one still refuses an approved row.
    check(`I4 RULE MOVED BY THE OWNER (2026-12-30 clear the counsel wording): the served set ${SET} is cleared, so none of its ${texts.length} public texts carries the draft banner, the NOT IN FORCE line or a clearance line (each stays unbound until the owner's exact approval record — J1)`,
      texts.length > 0 && texts.every((x) => !isDraftMarked(x.text) && !x.text.includes(NOT_IN_FORCE) && !CLEARANCE_ANY_RE.test(x.text.replace(/\s+/g, " "))))
    const ex = gen.extractPublicText
    const spec = `# T\n\nVersion: v1 · Document ID: VIP-LEGAL-X-01 · Document key: \`k\`\n\n<!-- PUBLIC TEXT BEGIN -->\n${clearedLine}\n\nWords.\n<!-- PUBLIC TEXT END -->\n`
    check("I4 POSITIVE CONTROL (RULE MOVED) the generator refuses a public text carrying the clearance line, and admits the same text without it",
      typeof ex === "function" && !!clearedLine && "error" in ex(spec) && !("error" in ex(spec.replace(`${clearedLine}\n\n`, ""))))
  }
  if (texts.length) {
    const tampered = texts.map((x, i) => (i === 0 ? { ...x, text: `${x.text} ` + "x" } : x))
    const unknown = [...texts, { ...texts[0], key: "surprise_document" }]
    check("I POSITIVE CONTROL one changed character, one missing text and one unknown text each fail the set closed; a changed entry changes the module",
      !agreement.platformLegalDocuments(tampered).ok && !agreement.platformLegalDocuments(texts.slice(1)).ok && !agreement.platformLegalDocuments(unknown).ok
      && (out.ok ? gen.buildGeneratedModule(SET, out.entries.map((e: any, i: number) => (i === 0 ? { ...e, sha256: "0".repeat(64) } : e))) !== raw(GENERATED) : false))
  }
  const appCode = ["app", "lib", "components"].filter(has).flatMap((r) => walk(r, /\.(ts|tsx)$/))
  const importers = appCode.filter((f) => f !== GENERATED && /platform-legal-texts\.generated/.test(blankComments(raw(f))))
  check(`I5 only lib/legal/subscription-agreement.ts loads the generated texts (${importers.length} importer)`, importers.length === 1 && importers[0] === "lib/legal/subscription-agreement.ts", importers)

  // ═══ §J THE BINDING RULE ═══════════════════════════════════════════════════════════════════════════════════════════════
  section("J — no draft binds; only an exact recorded approval of banner-free words does")
  const banner: string = agreement.DRAFT_BANNER ?? "DRAFT — OWNER AND QUALIFIED LEGAL COUNSEL REVIEW — NOT APPROVED FOR USE"
  const bare = (t: string) => t.split("\n").filter((l) => !l.includes(banner)).join("\n").trim()
  const approved = (d: any, over: Record<string, unknown> = {}) => ({ contract_type: d.approvalContractType ?? "subscription_agreement", version_label: d.versionLabel, content_sha256: d.sha256, approval_status: "approved", is_active: true, approved_by: "owner-and-counsel-record", ...over })
  const binding = (d: any, rows: any[]) => agreement.legalDocumentBinding(d, rows).binding as boolean
  check("J1 with no approval row, no document of the set binds", docs.length > 0 && docs.every((d) => !binding(d, [])))
  if (!setCleared) check("J2 even an exact approved, active, named-approver row for each draft's own version and fingerprint binds none of them (the banner refuses)", docs.length > 0 && docs.every((d) => !binding(d, [approved(d)])))
  else {
    // RULE MOVED BY THE OWNER (2026-12-30 clear the counsel wording): with no banner, the owner's exact record is what binds — and only
    // where the document has an approval type (DERIVED from the roles, so a type added later moves the set without editing this).
    const bound = docs.filter((d) => binding(d, [approved(d)])).map((d) => d.key)
    const typedKeys = docs.filter((d) => d.approvalContractType !== null).map((d) => d.key)
    check(`J2 RULE MOVED BY THE OWNER (2026-12-30 clear the counsel wording): with the set cleared, an exact approved, active, named-approver row binds exactly the ${typedKeys.length} documents that have an approval type (${bound.join(", ") || "none"}) and none of the other ${docs.length - typedKeys.length}`,
      typedKeys.length > 0 && bound.join() === typedKeys.join(), { bound, typedKeys })
    const planted = docs.map((d) => { const pt = `> **${banner}**\n\n${d.text}`; return { ...d, text: pt, sha256: contentHash(pt) } })
    check(`J2 POSITIVE CONTROL (RULE MOVED) the same exact rows for the same ${planted.length} cleared texts with a draft banner planted bind none of them — the binding rule still refuses a draft banner in an approved text`,
      planted.length > 0 && planted.every((d) => !binding(d, [approved(d)])))
  }
  const sub = docs.find((d) => d.key === "subscription_agreement")
  if (sub) {
    const s = { ...sub, text: bare(sub.text) }; s.sha256 = contentHash(s.text)
    check("J POSITIVE CONTROL the subscription agreement's banner-free words with an exact approved + active + approver row DO bind", !isDraftMarked(s.text) && binding(s, [approved(s)]))
    const misses: Array<[string, Record<string, unknown>]> = [["another fingerprint", { content_sha256: "0".repeat(64) }], ["another version", { version_label: "v1999-01-01" }], ["not active", { is_active: false }], ["still a draft", { approval_status: "draft" }], ["no approver", { approved_by: null }], ["another document type", { contract_type: "privacy_notice" }]]
    const leaked = misses.filter(([, over]) => binding(s, [approved(s, over)])).map(([w]) => w)
    check(`J3 every near miss of that row binds nothing (${misses.map(([w]) => w).join(", ")})`, leaked.length === 0, leaked)
  } else check("J3 the subscription agreement is in the set", false)
  const typeless = docs.filter((d) => d.approvalContractType === null)
  check(`J4 a document with no approval record type (${typeless.length}) cannot bind even banner-free with an exact row (m1353 NOT APPLIED)`, typeless.length > 0 && typeless.every((d) => { const s = { ...d, text: bare(d.text) }; s.sha256 = contentHash(s.text); return !binding(s, [approved(s, { contract_type: d.key })]) && !binding(s, [approved(s)]) }))
  const liveTypes = vocab.platform_contract_templates?.contract_type ?? []
  const typed = docs.filter((d) => d.approvalContractType !== null)
  check(`J5 every approval type the roles name is a live CHECK value (${typed.map((d) => d.approvalContractType).join(", ")} ⊆ ${liveTypes.join(", ")})`, liveTypes.length > 0 && typed.length > 0 && typed.every((d) => liveTypes.includes(d.approvalContractType)))
  const packet = blankComments(raw("supabase/migrations/m1353-platform-legal-document-set-approval-types.sql").replace(/^--.*$/gm, ""))
  // By STATE (scripts/packet-register.ts), never pinned to the NOT APPLIED header — the integrator's stamp would turn that pin red
  // because the work finished (CLAUDE.md §2). UNAPPLIED: scripts/check-vocabularies.ts does not yet hold the packet's CHECK, and J4
  // shows a typeless document cannot bind; STAMPED: every value of the packet's CHECK is in the regenerated vocabulary cache.
  const m1353 = raw("supabase/migrations/m1353-platform-legal-document-set-approval-types.sql")
  const CACHES = schemaCaches(ROOT)
  const stateJudge = (c: string, k: typeof CACHES) => [...stagedCacheProblems(c, k).problems, ...bodyClaimsApplied(c)]
  const st1353 = stagedCacheProblems(m1353, CACHES)
  check(`J6 the owner SQL packet m1353 is in an admitted state (${st1353.state ?? "neither"}) — UNAPPLIED: the vocabulary cache does not hold its CHECK · STAMPED: every value is in the regenerated cache — and its CHECK names every document that has no approval type yet, plus the three live values`,
    !!m1353 && st1353.state !== null && st1353.cacheable === 1 && stateJudge(m1353, CACHES).length === 0 && typeless.every((d) => packet.includes(`'${d.key}'`)) && ["subscription_agreement", "privacy_notice", "consent_wording"].every((v) => packet.includes(`'${v}'`)), { state: st1353.state, problems: st1353.problems })
  const c1353 = m1353 ? twoStateControl(m1353, CACHES, stateJudge) : ["m1353 absent"]
  check("J6 POSITIVE CONTROL (both states) the rule admits m1353 headed NOT APPLIED before the apply and stamped after the regeneration, refuses either head against the crossed vocabulary caches, and refuses every near-miss head", c1353.length === 0, c1353)
  const lbr = agreement.legalBindingRequired
  check("J7 production is read from the hosting environment: production → required; preview, development, a bare script → not",
    typeof lbr === "function" && lbr({ VERCEL_ENV: "production" }) && !lbr({ VERCEL_ENV: "preview", NODE_ENV: "production" }) && lbr({ NODE_ENV: "production" }) && !lbr({ NODE_ENV: "development" }) && !lbr({}))

  // ═══ §K THE CLICKWRAP, DRIVEN ═══════════════════════════════════════════════════════════════════════════════════════════
  section("K — the clickwrap: separate required boxes, a person's own submission, one receipt per document, re-prompt, production gate")
  const draftState = agreement.legalDocumentState(docs, [], false)
  const prodState = agreement.legalDocumentState(docs, [], true)
  const plan = agreement.planSignupClickwrap(draftState)
  const groups: string[] = plan.groups.map((g: any) => g.group)
  check(`K1 four separate required groups in order (${groups.join(", ")}), each with its documents linked by exact version, none of them marketing`,
    groups.join() === "terms,subscription,privacy,dpa" && plan.groups.every((g: any) => g.documents.length > 0 && g.documents.every((d: any) => d.href === `/legal?document=${encodeURIComponent(d.key)}&version=${encodeURIComponent(d.versionLabel)}#document`)) && !groups.some((g) => /market/i.test(g)))
  check("K2 every draft link is labeled as a draft not approved by licensed counsel, and the held notice is shown", plan.groups.every((g: any) => g.documents.every((d: any) => !d.binding && d.statusLabel === agreement.LEGAL_DRAFT_STATUS_LABEL)) && !plan.allBinding && typeof plan.heldNotice === "string")
  const versions = Object.fromEntries(plan.groups.flatMap((g: any) => g.documents.map((d: any) => [d.key, d.versionLabel])))
  const full = (over: Record<string, unknown> = {}) => ({ acknowledgments: { terms: true, subscription: true, privacy: true, dpa: true }, documentVersions: versions, via: agreement.PERSON_CLICKWRAP_SUBMISSION, tier: "team", ...over })
  const refuse = (state: any, s: any) => agreement.clickwrapRefusal(state, s) as string | null
  check("K POSITIVE CONTROL a person's own submission with every box checked on the versions shown is admitted", refuse(draftState, full()) === null)
  const unchecked = groups.filter((g) => refuse(draftState, full({ acknowledgments: { ...full().acknowledgments, [g]: false } })) === null)
  check("K3 each required box left unchecked refuses the whole acceptance (all four)", unchecked.length === 0, unchecked)
  const sloppy = [{}, { terms: "yes", subscription: true, privacy: true, dpa: true }, { terms: 1, subscription: true, privacy: true, dpa: true }, null]
  check("K4 an empty set of boxes, a truthy non-boolean and a missing object are each refused (only a literal true counts)", sloppy.every((a) => refuse(draftState, full({ acknowledgments: a })) !== null))
  const bundled = refuse(draftState, full({ acknowledgments: { ...full().acknowledgments, marketing: true } }))
  check("K5 marketing consent bundled into the required acknowledgments is refused, and the refusal says it is separate", !!bundled && /separate/i.test(bundled), bundled)
  const notPerson = [undefined, "ai_assistant", "model_proposal", "voice_agent", "server_job"].filter((via) => refuse(draftState, full({ via })) === null)
  check("K6 CANARY — anything but a person's own submission is refused: an assistant's proposal, a model, a voice agent or a job never signs", notPerson.length === 0, notPerson)
  const stale = refuse(draftState, full({ documentVersions: { ...versions, platform_terms: "v2026-11-01-draft" } }))
  const extra = refuse(draftState, full({ documentVersions: { ...versions, consumer_privacy_notice: "v2026-12-07-draft" } }))
  check("K7 a stale version of any linked document, and a document that is not part of the sign-up, are refused", !!stale && /changed/.test(stale) && !!extra)
  const prodPlan = agreement.planSignupClickwrap(prodState)
  const heldRefusal = refuse(prodState, full())
  check("K8 production with unapproved documents offers none, and refuses the acceptance as held", prodPlan.groups.every((g: any) => g.documents.length === 0) && !prodPlan.allBinding && !!heldRefusal && /paused/.test(heldRefusal), heldRefusal)
  const rows = agreement.legalReceiptRows(draftState, full(), { email: "signer@example.test", ip_address: "203.0.113.9", user_agent: "guard-browser/1.0" }) as any[]
  const offered = plan.groups.flatMap((g: any) => g.documents)
  const rowOk = (r: any) => { const d = docs.find((x) => r.tos_version === `${x.key}@${x.versionLabel}#${x.sha256.slice(0, 12)}`); return !!d && r.content_sha256 === d.sha256 && d.sha256 === contentHash(d.text) && r.ip_address === "203.0.113.9" && r.user_agent === "guard-browser/1.0" }
  check(`K9 one receipt per document acknowledged (${rows.length} for ${offered.length} documents), each carrying key, exact version, fingerprint prefix, the full fingerprint of the exact text, network address and browser`,
    rows.length === offered.length && rows.length > 0 && new Set(rows.map((r) => r.tos_version)).size === rows.length && rows.every(rowOk) && !rows.some((r) => /consumer_privacy_notice|estimate_disclaimers|market/.test(r.tos_version)))
  const parse = agreement.parseLegalReceiptVersionKey
  check("K9 the receipt key reads back, and an older terms row (a bare version) is not a document receipt", typeof parse === "function" && rows.every((r) => !!parse(r.tos_version)) && parse("2026-07-01") === null && parse("platform_terms@v1#zz") === null)
  const receipts = new Map<string, string | null>(rows.map((r) => [r.tos_version, r.content_sha256]))
  const changedText = docs.map((d) => (d.key === "platform_terms" ? { ...d, text: `${d.text}\n\nOne more sentence.`, sha256: contentHash(`${d.text}\n\nOne more sentence.`) } : d))
  const changedLabel = docs.map((d) => (d.key === "cookie_notice" ? { ...d, versionLabel: "v2027-01-15" } : d))
  const need = (list: any[]) => agreement.documentsNeedingAcknowledgment(agreement.legalDocumentState(list, [], false), receipts).map((d: any) => d.key).join()
  check("K POSITIVE CONTROL a person holding a receipt for every current version is not asked again", need(docs) === "")
  check("K10 a changed text under the SAME version label re-prompts that one document; a changed version label re-prompts that one document",
    need(changedText) === "platform_terms" && need(changedLabel) === "cookie_notice", { text: need(changedText), label: need(changedLabel) })
  check("K10 the organization's documents (subscription agreement, addendum) are never re-prompted to each user — their signatory re-signs on Billing",
    !agreement.documentsNeedingAcknowledgment(draftState, new Map()).some((d: any) => d.key === "subscription_agreement" || d.key === "data_processing_addendum"))
  // K10b — re-prompt only on a MATERIAL change: an existing account that was never shown a draft is not asked for it (nothing
  // changed for that person, and a draft binds no one), but an APPROVED version coming into force is asked of everyone.
  const neverShown = agreement.documentsNeedingAcknowledgment(draftState, new Map([["2026-07-01", null]])).map((d: any) => d.key)
  const personalKeys = docs.filter((d) => draftState.documents.find((x: any) => x.key === d.key)?.personal).map((d) => d.key)
  check("K10b a draft the person never acknowledged is not put to an existing account (the older terms row alone triggers nothing)", neverShown.length === 0 && personalKeys.length > 0, neverShown)
  const boundPersonal = (() => { const b = docs.map((d) => { const s = { ...d, text: bare(d.text), approvalContractType: "subscription_agreement" }; s.sha256 = contentHash(s.text); return s }); return agreement.legalDocumentState(b, b.map((d) => approved(d)), false) })()
  const askedBound = agreement.documentsNeedingAcknowledgment(boundPersonal, new Map()).map((d: any) => d.key)
  check("K10b POSITIVE CONTROL once a version is approved, a person with no receipt for it IS asked — every personal document, never the organization's",
    askedBound.length === personalKeys.length && personalKeys.every((k) => askedBound.includes(k)) && !askedBound.includes("subscription_agreement"), { askedBound, personalKeys })
  const gate =(state: any, rec: Map<string, string | null>) => agreement.decideSubscriberLegalGate({ state, receipts: rec, tier: "team" })
  const bound = docs.map((d) => { const s = { ...d, text: bare(d.text), approvalContractType: "subscription_agreement" }; s.sha256 = contentHash(s.text); return s })
  const boundState = agreement.legalDocumentState(bound, bound.map((d) => approved(d)), true)
  const boundRows = agreement.legalReceiptRows(boundState, { ...full(), documentVersions: Object.fromEntries(bound.map((d) => [d.key, d.versionLabel])) }, { email: "e", ip_address: null, user_agent: null }) as any[]
  const g1 = gate(draftState, new Map()), g2 = gate(prodState, receipts), g3 = gate(boundState, new Map()), g4 = gate(boundState, new Map(boundRows.map((r) => [r.tos_version, r.content_sha256])))
  check("K11 the account gate: outside production it proceeds, labeled not binding; in production an unapproved set is HELD even with receipts",
    g1.proceed && g1.binding === false && !g2.proceed && g2.held === true && /Nothing was created/.test(g2.error))
  check("K11 POSITIVE CONTROL an all-approved set in production refuses a signer with no receipts (not held) and admits one holding every receipt, as binding",
    !g3.proceed && g3.held === false && g4.proceed && g4.binding === true, { g3, g4: g4.proceed })
  const rpc = agreement.resolvePrivacyController
  const pl = rpc({ kind: "platform" }), tn = rpc({ kind: "tenant", brokerageName: "Harbor Realty (fake)" }), tu = rpc({ kind: "tenant", brokerageName: "  " })
  check("K12 the responsible business is named per site: the platform's own site → VIPAgents.ai (no processor); a brokerage's site → the brokerage, VIPAgents.ai only its processor; never a guessed name",
    pl.controller === "VIPAgents.ai" && pl.processor === null && pl.noticeKey === "platform_privacy_notice" && tn.controller === "Harbor Realty (fake)" && tn.processor === "VIPAgents.ai" && tn.noticeKey === "consumer_privacy_notice"
    && tu.controller === "The brokerage that runs this site" && !/VIPAgents\.ai is responsible/.test(tn.sentence) && /Harbor Realty \(fake\) is responsible/.test(tn.sentence))
  // K12b ONE DECISION — the legal page and every form's short controller line (lane 159E1, consent-component) name the SAME
  // controller for the same site name: the platform's name and its spelling come from the consent kernel, not a second literal.
  const kernel = await load("lib/kernel/compliance/consent-component.ts")
  const agree = (name: string) => (rpc({ kind: "tenant", brokerageName: name }).noticeKey === "platform_privacy_notice") === (kernel.controllerStatementKey(name) === "controller_statement_platform")
  const sample = [kernel.PLATFORM_CONTROLLER_NAME, "VIP Agents", "vipagents.ai", "Harbor Realty (fake)", "VIP Agents Realty Group (fake)"]
  check("K12b the legal page and every form's controller line agree for every site name (one decision: the consent kernel's), and the platform is named by the kernel's own spelling",
    typeof kernel.controllerStatementKey === "function" && sample.every(agree) && pl.controller === kernel.PLATFORM_CONTROLLER_NAME
    && /PLATFORM_CONTROLLER_NAME/.test(stripComments(raw("lib/legal/subscription-agreement.ts"))) && !/"VIPAgents\.ai"/.test(stripComments(raw("lib/legal/subscription-agreement.ts"))), sample.filter((n) => !agree(n)))
  check("K12b POSITIVE CONTROL a resolver that decides by its own rule is caught disagreeing", !((n: string) => ((n === "VIP Agents" ? false : /vip/i.test(n)) === (kernel.controllerStatementKey(n) === "controller_statement_platform")))("VIP Agents"))
  const dpa = agreement.dataProcessingAddendumRequired
  check("K13 the data processing addendum is required for every business plan and for an unknown plan", ["solo_agent", "team", "brokerage", "multi_location", null].every((t) => dpa(t)) && !dpa("consumer"))

  // ═══ §L THE ACTIONS, DRIVEN ════════════════════════════════════════════════════════════════════════════════════════════
  section("L — the acceptance door, the banner, the staff log and the sign-up gate, driven in memory")
  const tierRow = { tier_name: "team", display_name: "Team", description: "", marketing_bullets: [], is_featured: true, monthly_price_cents: 19900, annual_price_cents: 199000, setup_fee_cents: 50000, is_active: true }
  const mem = memSupabase({
    platform_settings: [{ id: "00000000-0000-4000-8000-0000000000a1", tos_version: "2026-07-01", product_brand: null }],
    platform_tos_acceptances: [], platform_contract_templates: [], subscription_tiers: [tierRow], superadmin_audit_log: [],
    // Re-pointed by lane 159F4 (R2C-01, wave 159): the sign-up acceptance is recorded BEFORE the account exists
    // (app/get-started/trial-funnel-form.tsx), and an email that already has an account is now accepted only from that person's
    // session. The signer's account row is therefore created after the sign-up (below, before the banner checks), as the funnel does.
    users: [{ id: "00000000-0000-4000-8000-0000000000c1", email: "staff@example.test", user_type: "admin", platform_role: "superadmin", brokerage_id: null }],
  }, { uuidIds: true, unique: LIVE_RECEIPT_UNIQUE })
  G.__C.mem = mem
  const T = (t: string): any[] => mem.tables[t] ?? []
  const savedEnv = { VERCEL_ENV: process.env.VERCEL_ENV, NODE_ENV: process.env.NODE_ENV }
  delete process.env.VERCEL_ENV
  if (process.env.NODE_ENV === "production") delete (process.env as any).NODE_ENV
  const tos = await load("app/actions/public/tos-acceptance.ts")
  const shown = typeof tiers.subscriptionRenewalTerms === "function" ? tiers.subscriptionRenewalTerms({ tier: tiers.publicTierFromRow(tierRow), activation: "trial", billingCycle: "monthly", trialDays: tiers.SELF_SERVE_TRIAL_DAYS }) : ""
  const legal = (over: Record<string, unknown> = {}) => ({ acknowledgments: { terms: true, subscription: true, privacy: true, dpa: true }, documentVersions: versions, via: "person_browser_clickwrap", offer: { tier: "team", activation: "trial", billingCycle: "monthly", customPricingRequested: false, shownTerms: shown }, ...over })
  // Type-level only: a callback that returns `any` (a dynamically imported module) inferred X as unknown through `() => Promise<X>`.
  const quietly = async <X>(fn: () => Promise<X> | X): Promise<Awaited<X>> => { const e = console.error; console.error = () => {}; try { return await fn() } finally { console.error = e } }
  const accept = (l: any, email = "signer@example.test") => quietly(() => tos.recordTosAcceptanceAction({ email, version: "2026-07-01", legal: l }))
  if (typeof tos.recordTosAcceptanceAction === "function") {
    const refusals: Array<[string, any]> = [
      ["a box unchecked", legal({ acknowledgments: { terms: true, subscription: false, privacy: true, dpa: true } })],
      ["a different price than the catalog's", legal({ offer: { ...legal().offer, shownTerms: shown.replace(/\$[\d,]+/, "$1") } })],
      ["an assistant's proposal", legal({ via: "ai_assistant" })],
      ["marketing bundled", legal({ acknowledgments: { terms: true, subscription: true, privacy: true, dpa: true, marketing: true } })],
      ["a plan that does not exist", legal({ offer: { ...legal().offer, tier: "imaginary_plan" } })],
    ]
    const leaks: string[] = []
    for (const [what, l] of refusals) { const r = await accept(l); if (r.ok || T("platform_tos_acceptances").length > 0 || T("superadmin_audit_log").length > 0) leaks.push(what) }
    check(`L1 every refused acceptance (${refusals.map(([w]) => w).join("; ")}) writes NOTHING — no receipt, no evidence`, leaks.length === 0, leaks)
    check("L1 POSITIVE CONTROL the price finder really changed the sentence (the refusal above is about the price, not a typo in the fixture)", shown.length > 0 && shown !== shown.replace(/\$[\d,]+/, "$1") && /renews automatically/.test(shown))
    const ok = await accept(legal())
    const docRows = T("platform_tos_acceptances").filter((r) => String(r.tos_version).includes("@"))
    const legacy = T("platform_tos_acceptances").filter((r) => r.tos_version === "2026-07-01")
    check(`L2 an admitted sign-up writes one receipt per document (${docRows.length}) plus the terms row, each with exact version, fingerprint, network address and browser`,
      ok.ok === true && ok.documents === offered.length && ok.binding === false && docRows.length === offered.length && legacy.length === 1 && docRows.every((r) => rowOk(r) && r.email === "signer@example.test"), { ok, docRows: docRows.length })
    const ev = T("superadmin_audit_log").find((r) => r.action === "platform_tos.accepted")
    const ld = ev?.details?.legal_documents
    check("L3 the evidence row names every document, every box, the plan, the exact renewal sentence shown and its fingerprint, and that nothing was binding",
      !!ld && ld.documents?.length === offered.length && Object.values(ld.acknowledgments ?? {}).every((v) => v === true) && ld.offer?.renewal_terms === shown && ld.offer?.renewal_terms_sha256 === sha256(shown) && ld.all_binding === false && /never part of this acceptance/.test(ld.marketing ?? ""), ld)
    const snapshot = JSON.stringify(docRows)
    const again = await accept(legal())
    check("L4 accepting again never rewrites a receipt (DG-04, append-only; while the live unique index holds, a repeat of the same version and text is kept as it was, not written twice)", again.ok &&T("platform_tos_acceptances").filter((r) => String(r.tos_version).includes("@")).length === offered.length && JSON.stringify(T("platform_tos_acceptances").filter((r) => String(r.tos_version).includes("@"))) === snapshot)
    process.env.VERCEL_ENV = "production"
    const before = T("platform_tos_acceptances").length
    const held = await accept(legal(), "other@example.test")
    process.env.VERCEL_ENV = "preview"
    check("L5 in production the same submission on unapproved documents is refused as held, and nothing is written", !held.ok && /paused/.test(held.error ?? "") && T("platform_tos_acceptances").length === before, held)
    delete process.env.VERCEL_ENV

    // The banner — the signed-in person's own session (never a body-supplied email). The sign-up has now created the account.
    mem.tables.users.push({ id: "00000000-0000-4000-8000-0000000000b1", email: "signer@example.test", user_type: "broker_owner", platform_role: null, brokerage_id: null })
    G.__C.user = { id: "00000000-0000-4000-8000-0000000000b1", email: "signer@example.test" }
    const s1 = await quietly(() => tos.checkCurrentUserTosStatusAction())
    check("L6 POSITIVE CONTROL a person holding every current receipt is not asked again", s1.ok && s1.needsAcceptance === false && (s1.documents ?? []).length === 0, s1)
    const terms = T("platform_tos_acceptances").find((r) => String(r.tos_version).startsWith("platform_terms@"))
    const current = terms?.tos_version
    if (terms) terms.tos_version = "platform_terms@v2026-11-01-draft#000000000000"
    const s2 = await quietly(() => tos.checkCurrentUserTosStatusAction())
    const tdoc = docs.find((d) => d.key === "platform_terms")
    check("L7 a person whose receipt is for an earlier version is asked again, with a link to the exact current version",
      s2.ok && s2.needsAcceptance === true && (s2.documents ?? []).length === 1 && s2.documents[0].title === tdoc?.title && s2.documents[0].href === agreement.legalDocumentHref(tdoc ?? { key: "", versionLabel: "" }), s2)
    const acc = await quietly(() => tos.acceptCurrentTosAsCurrentUserAction())
    const s3 = await quietly(() => tos.checkCurrentUserTosStatusAction())
    check("L8 the person's own click records the new receipt beside the old one (the old one is kept, never rewritten), and the prompt clears",
      acc.ok && T("platform_tos_acceptances").some((r) => r.tos_version === current) && T("platform_tos_acceptances").some((r) => r.tos_version === "platform_terms@v2026-11-01-draft#000000000000") && s3.ok && s3.needsAcceptance === false, { acc, s3 })
    G.__C.user = null
    const anon = await quietly(() => tos.acceptCurrentTosAsCurrentUserAction())
    check("L8 POSITIVE CONTROL with no session the banner's accept refuses (the email is never taken from a request)", !anon.ok)

    G.__C.user = { id: "00000000-0000-4000-8000-0000000000c1", email: "staff@example.test" }
    const log = await quietly(() => tos.listTosAcceptancesAction())
    const byKey = (k: string) => (log.ok ? log.rows : []).find((r: any) => r.tos_version === k)
    const shownLabels = (log.ok ? log.rows : []).map((r: any) => r.document ?? "")
    check("L9 staff see each receipt by document title and version (never its internal key), current receipts as the same text and the earlier one as an earlier version",
      // FIXTURE MOVED (2026-12-30): the label was pinned to "Platform Terms of Service (version v2026-12-07-draft)"; it is now derived from
      // the served document (title and version), exact equality — the same rule, true for whichever set is served.
      log.ok && byKey(current)?.fingerprint === "match" && !!tdoc && byKey(current)?.document === `${tdoc.title} (version ${tdoc.versionLabel})` && byKey("platform_terms@v2026-11-01-draft#000000000000")?.fingerprint === "earlier_version" && shownLabels.every((s: string) => !/[a-z]+_[a-z]+/.test(s)), log.ok ? shownLabels.slice(0, 3) : log)
    G.__C.user = { id: "00000000-0000-4000-8000-0000000000b1", email: "signer@example.test" }
    const denied = await quietly(() => tos.listTosAcceptancesAction())
    check("L9 POSITIVE CONTROL a subscriber is refused the staff log", !denied.ok)
    G.__C.user = null
    await whoMayList(tos, quietly)
    G.__C.mem = mem
  } else check("L0 the acceptance actions load from ROOT", false)
  if (savedEnv.VERCEL_ENV !== undefined) process.env.VERCEL_ENV = savedEnv.VERCEL_ENV
  if (savedEnv.NODE_ENV !== undefined) (process.env as any).NODE_ENV = savedEnv.NODE_ENV

  const signup = stripComments(raw("app/actions/auth/signup-brokerage.ts"))
  const gateBeforeCreate = (src: string) => { const g = src.search(/decideSubscriberLegalGate\(/), c = src.search(/createTenantCore\(service/); return g > 0 && c > g && /if \(!legalGate\.proceed\) return \{ ok: false, error: legalGate\.error, legalHeld: legalGate\.held \}/.test(src.slice(g, c)) }
  check("L10 the sign-up action decides the legal gate BEFORE it creates the account, refuses with the held flag, and links the receipts to the new user and tenant by evidence",
    gateBeforeCreate(signup) && /action: "platform_legal\.receipts_linked"/.test(signup) && /readLegalReceipts\(service, input\.adminEmail/.test(signup))
  check("L10 POSITIVE CONTROL the order finder fails when the account is created first", !gateBeforeCreate("const c = await createTenantCore(service, {}); const legalGate = decideSubscriberLegalGate({}); if (!legalGate.proceed) return { ok: false, error: legalGate.error, legalHeld: legalGate.held }"))

  // ═══ §M THE PAGES ══════════════════════════════════════════════════════════════════════════════════════════════════════
  section("M — the sign-up boxes start unchecked; marketing is separate; the legal page renders by exact version")
  const form = blankComments(raw("app/get-started/trial-funnel-form.tsx"))
  const formNoStrings = blankStrings(form)
  check("M1 no checkbox on the sign-up form starts checked (no defaultChecked, no checked={true}, no bare checked)", !!form && !prechecked(formNoStrings))
  check("M POSITIVE CONTROL the pre-checked finder catches each spelling and passes a controlled box", prechecked(`<input type="checkbox" defaultChecked />`) && prechecked(`<input checked={true} />`) && prechecked(`<input type="checkbox" checked />`) && prechecked(`<input checked onChange={f} />`) && !prechecked(`<input type="checkbox" checked={acks[g.group] === true} />`) && !prechecked(`onChange={(e) => set({ a: e.target.checked })}`))
  check("M2 the required boxes start from an empty choice map and are controlled by it; the marketing box starts false",
    /useState<Record<string, boolean>>\(\{\}\)/.test(form) && /checked=\{acks\[g\.group\] === true\}/.test(form) && /\[mktGiven, setMktGiven\] = useState\(false\)/.test(form))
  check("M3 the button stays disabled until EVERY planned group has its documents and its box checked",
    /const tosAccepted = legalGroups\.length > 0 && legalGroups\.every\(\(g\) => g\.documents\.length > 0 && acks\[g\.group\] === true\)/.test(form) && /disabled=\{isPending \|\| !tosAccepted\}/.test(form))
  check("M4 marketing is never inside the acknowledgments: they are built only from the planned groups, and the optional box is recorded separately after the acceptance",
    /acknowledgments: Object\.fromEntries\(legal\.groups\.map\(\(g\) => \[g\.group, acks\[g\.group\] === true\]\)\)/.test(form) && form.search(/if \(!tosRecorded\.ok\)/) < form.search(/capturePlatformProspectAction\(/) && form.search(/capturePlatformProspectAction\(/) < form.search(/signupBrokerageAction\(\{/) && /data-marketing-consent="optional"/.test(form))
  check("M5 the subscription box shows the renewal sentence from the catalog's own numbers, and the form never imports the server rules module",
    /subscriptionRenewalTerms\(\{ tier: \{ \.\.\.selectedTier, customPriced: selectedTier\.customPriced \|\| customPricing \}, activation, billingCycle, trialDays: SELF_SERVE_TRIAL_DAYS \}\)/.test(form) && /data-renewal-terms="shown"/.test(form) && !/@\/lib\/legal\/subscription-agreement/.test(form))
  const pageSrc = blankComments(raw("app/get-started/page.tsx"))
  check("M6 the sign-up page plans the boxes on the server and hands the form plain data and the marketing wording", /planSignupClickwrap\(state\)/.test(pageSrc) && /legal=\{legal\} marketing=\{marketing\}/.test(pageSrc))
  const legalPage = blankComments(raw("app/legal/page.tsx"))
  check("M7 the legal page renders one document by its exact key AND version, holds unapproved versions back where binding is required, names who is responsible, and keeps the copyright notice",
    /d\.key === asked && d\.versionLabel === askedVersion/.test(legalPage) && /d\.binding \|\| !state\?\.bindingRequired/.test(legalPage) && /resolvePrivacyController\(/.test(legalPage) && /platformRightsNotice\(\{ holder: name/.test(legalPage) && /id="copyright"/.test(legalPage))
  if (typeof tiers.subscriptionRenewalTerms === "function") {
    const t = tiers.publicTierFromRow(tierRow)
    const paidAnnual = tiers.subscriptionRenewalTerms({ tier: t, activation: "paid", billingCycle: "annual", trialDays: 14 })
    const custom = tiers.subscriptionRenewalTerms({ tier: { ...t, customPriced: true }, activation: "trial", billingCycle: "monthly", trialDays: 14 })
    const unpriced = tiers.subscriptionRenewalTerms({ tier: { ...t, monthlyCents: 0, annualCents: 0 }, activation: "paid", billingCycle: "monthly", trialDays: 14 })
    check("M8 the renewal sentence states price, cadence, automatic renewal until canceled, the setup fee and how to cancel — from the tier row's numbers",
      /renews automatically each month at \$199 a month/.test(shown) && /\$1,990 a year/.test(shown) && /one-time \$500 setup fee/.test(shown) && /cancel online at any time from the Billing page/.test(shown)
      && /renews automatically each year at \$1,990 a year until you cancel/.test(paidAnnual) && /priced by a person/.test(custom) && /nothing can be charged/.test(unpriced))
  }

  // ═══ §N A PERSON, NEVER AN AI ══════════════════════════════════════════════════════════════════════════════════════════
  section("N — no AI tool, voice, agent or API route can accept or sign for a person")
  const AI_ROOTS = ["lib/ai", "lib/agents", "lib/assistant", "lib/agentic-os", "lib/managers", "lib/live-agent", "lib/voice", "lib/ai-isa", "app/api"].filter(has)
  const aiFiles = [...AI_ROOTS.flatMap((r) => walk(r, /\.(ts|tsx)$/)), ...["lib/kernel/ai-tools.ts", "lib/platform/prospect-agent-tools.ts"].filter(has)]
  const reach = aiFiles.map((f) => [f, namesAcceptance(stripComments(raw(f)))] as const).filter(([, n]) => n.length > 0)
  check(`N1 none of ${aiFiles.length} AI, voice, agent and API files names an acceptance door or the person-submission marker`, aiFiles.length > 0 && reach.length === 0, reach)
  const markerFiles = appCode.filter((f) => /["'`]person_browser_clickwrap["'`]/.test(stripComments(raw(f))))
  check(`N2 the person-submission marker is spelled in exactly two places: the rules module and the person's own sign-up form (${markerFiles.join(", ")})`,
    markerFiles.length === 2 && markerFiles.includes("lib/legal/subscription-agreement.ts") && markerFiles.includes("app/get-started/trial-funnel-form.tsx"))
  check("N POSITIVE CONTROL a planted tool calling the acceptance door is caught; the same words in a comment are not", namesAcceptance(stripComments(`export const tool = async () => recordTosAcceptanceAction({ email })\n`)).length === 1 && namesAcceptance(stripComments(`// never call recordTosAcceptanceAction from a tool\nexport const x = 1\n`)).length === 0)
}

main().catch((e) => { console.error(e); console.log(`\n${passed} passed, ${failed + 1} failed`); console.log("WAVE159_L_FAIL"); process.exit(1) })
