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
 *   §O  THE LEGAL LANE'S PROMISES, DRIVEN (2026-12-30) — an approval cannot be recorded for a clause-map promise the product does not
 *       keep; a receipt taken before the approval does not count after it; earlier versions are served exactly as recorded and, in
 *       production, only if approved; the generator passes only a row recorded Present; the biometric retention schedule (B-31)
 *       withdraws what is due through the real doors, keeps what is not, acts once, fails closed and escalates once. Blanks never bind
 *       (B-22): §B, §J and §K controls FILL a text's blanks (FIXTURE MOVED) and a STRICTER check proves the unfilled text is refused.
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
// B-22 (review of d415cee67, P0: blanks never bind): a text still holding a blank is refused on that ground, so a control that means
// to show what ELSE refuses a text fills its blanks first. One pattern per blank form the product refuses (openLegalBlanks); every
// control that fills asserts openLegalBlanks of the result is empty, so a form this misses shows up red, never as a silent pass.
const fillBlanks = (t: string): string => t.replace(/\[\[\s*[^\[\]\n]{1,80}?\s*\]\]|\{\{\s*[^{}\n]{1,80}?\s*\}\}|_{4,}|\[(?:TBD|TODO|TBC|INSERT[^\]\n]{0,60})\]/g, "a filled value")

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

/** FIXTURE (legal r4 P1): the fingerprint an approval records — the text filled with the PLATFORM values the case passes (the
 *  platform group is DERIVED from the product's own filler: what it reports missing, by group, with nothing given). */
function approvalFingerprintOf(agreement: any, d: { text: string; key?: string | null }, values: Record<string, any> = {}): string | null {
  const names = new Set((agreement.fillLegalRunTimeFields?.(d.text, d.key ?? null, {})?.missing ?? []).filter((m: any) => m.group === "platform").map((m: any) => m.fieldName))
  return agreement.fillLegalRunTimeFields?.(d.text, d.key ?? null, Object.fromEntries(Object.entries(values).filter(([k]) => names.has(k))))?.sha256 ?? null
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
    // STRICTER (B-22): with every blank FILLED each draft is still refused recorded approved — the banner alone holds it.
    const heldOnlyByBlanks = draftFiles.filter((f) => { const t = fillBlanks(raw(f)); return refusal({ approval_status: "approved", body_text: t, content_sha256: contentHash(t) }) === null })
    check(`B1 STRICTER (B-22) the ${draftFiles.length} drafts with every blank filled are still refused recorded APPROVED (the banner, not the blanks, holds each one)`, draftFiles.length > 0 && heldOnlyByBlanks.length === 0, { heldOnlyByBlanks })
    const specimen = files.find((f) => /\/04-/.test(f)) ?? files[0]
    const unfilled = specimen ? withoutHeader(raw(specimen)) : ""
    const unfilledBlanks: string[] = agreement.openLegalBlanks?.(unfilled) ?? []
    const blankRefusal = refusal({ approval_status: "approved", body_text: unfilled, content_sha256: contentHash(unfilled) }) ?? ""
    check(`B1 STRICTER (B-22, review of d415cee67 P0) the same draft without its header lines but with its ${unfilledBlanks.length} blanks still open is refused recorded APPROVED, and the refusal names every blank`,
      unfilledBlanks.length > 0 && !isDraftMarked(unfilled) && unfilledBlanks.every((b) => blankRefusal.includes(b)), { unfilledBlanks, blankRefusal })
    // FIXTURE MOVED (B-22): the control fills the blanks, so the header is still the one thing it removes and the one thing it proves.
    const bare = fillBlanks(unfilled)
    check("B1 POSITIVE CONTROL (FIXTURE MOVED: blanks filled) the same draft without its two header lines, approved and hashed, IS activatable (so the header is what refuses it)",
      !!specimen && (agreement.openLegalBlanks?.(bare) ?? ["unloaded"]).length === 0 && !isDraftMarked(bare) && refusal({ approval_status: "approved", body_text: bare, content_sha256: contentHash(bare) }) === null)
    const onlyNotInForce = bare ? `> **${NOT_IN_FORCE}**\n\n${bare}` : ""
    check("B2 FINDING (FIXTURE MOVED: blanks filled) the product reads only the platform banner: a text carrying ONLY the NOT IN FORCE line would be activatable — which is why A4 requires both lines",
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
    const exact = drafts.filter((e) => consent.consentWordingActivation(e, approval(e, sha256(consent.consentWordingApprovalText?.(e) ?? e.template!)), sha256).state === "active").length /* WORDING MOVED (wave 160 LP1): the hash covers the voicemail words too */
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
  await legalLaneProofs({ agreement, contentHash })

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
    // FIXTURE MOVED (review of d415cee67, P1: the clause map is the gate): a document with no clause map is now refused, so the specimen
    // carries a one-row map; STRICTER below: the same specimen without its map is refused.
    const map = "\n## Clause map\n\n| ID | Clause | Where | Owner | Today |\n|---|---|---|---|---|\n| PL-99-01 | Words | page | `owner` | Present |\n"
    const spec = `# T\n\nVersion: v1 · Document ID: VIP-LEGAL-X-01 · Document key: \`k\`\n\n<!-- PUBLIC TEXT BEGIN -->\n${clearedLine}\n\nWords.\n<!-- PUBLIC TEXT END -->\n${map}`
    check("I4 POSITIVE CONTROL (RULE MOVED; FIXTURE MOVED: the specimen has a clause map) the generator refuses a public text carrying the clearance line, and admits the same text without it",
      typeof ex === "function" && !!clearedLine && "error" in ex(spec) && !("error" in ex(spec.replace(`${clearedLine}\n\n`, ""))))
    const noMap = typeof ex === "function" ? ex(spec.replace(`${clearedLine}\n\n`, "").replace(map, "")) : null
    check("I4 STRICTER (the clause map is the gate) the same specimen without a clause map is refused — never read as \"nothing open\"", !!noMap && "error" in noMap && /clause map/i.test(noMap.error), noMap)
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
  // FIXTURE MOVED (review of d415cee67, P1: a receipt taken before the approval does not count after it): the binding now needs the
  // approval TIME, so the fixture row carries one; J3 proves a row without it, or with an unreadable one, binds nothing.
  // FIXTURE MOVED (legal r4, review of a58147f2b P1: the approval binds the FILLED platform values): an approval row now carries the
  // fingerprint of its text filled with the platform's values as they were approved — DERIVED from the product's own filler, with
  // the values the case passes to the binding (none here). R4 drives the real approval door and proves a row without it, or with a
  // moved value, binds nothing.
  const approvalFp = (d: any, values: Record<string, any> = {}) => approvalFingerprintOf(agreement, d, values)
  const approved = (d: any, over: Record<string, unknown> = {}) => ({ contract_type: d.approvalContractType ?? "subscription_agreement", version_label: d.versionLabel, content_sha256: d.sha256, approval_status: "approved", is_active: true, approved_by: "owner-approval-record", approved_at: "2026-12-30T12:00:00.000Z", platform_values_sha256: approvalFp(d), ...over })
  const blanksOf = (d: any): string[] => agreement.openLegalBlanks?.(d.text, d.key) ?? ["openLegalBlanks did not load"]
  // STRICTER ASSERTION (legal r3b, owner 2026-12-31): a PLATFORM field the operator's record does not hold keeps a version from
  // binding as an open blank does — DERIVED from the product's own fill (what it reports missing with no record given), never pinned.
  const unrecordedOf = (d: any): string[] => (agreement.fillLegalRunTimeFields?.(d.text, d.key, {})?.missing ?? [{ fieldName: "fillLegalRunTimeFields did not load", group: "platform" }]).filter((m: any) => m.group === "platform").map((m: any) => m.fieldName)
  const ready = (d: any) => blanksOf(d).length === 0 && unrecordedOf(d).length === 0 && Array.isArray(d.openPromises) && d.openPromises.length === 0
  const filledDoc = (d: any, over: Record<string, unknown> = {}) => { const t = fillBlanks(bare(d.text)); return { ...d, text: t, sha256: contentHash(t), openPromises: [], ...over } }
  const binding = (d: any, rows: any[]) => agreement.legalDocumentBinding(d, rows).binding as boolean
  check("J1 with no approval row, no document of the set binds", docs.length > 0 && docs.every((d) => !binding(d, [])))
  if (!setCleared) check("J2 even an exact approved, active, named-approver row for each draft's own version and fingerprint binds none of them (the banner refuses)", docs.length > 0 && docs.every((d) => !binding(d, [approved(d)])))
  else {
    // RULE MOVED BY THE OWNER (2026-12-30 clear the counsel wording): with no banner, the owner's exact record is what binds — and only
    // where the document has an approval type (DERIVED from the roles, so a type added later moves the set without editing this).
    // STRICTER ASSERTION (B-22 and the clause map, review of d415cee67 P0/P1): the RULE MOVED BY THE OWNER above said an exact row binds
    // every document that has an approval type. A document still holding an open blank, or a clause-map promise the product does not
    // keep, now binds no one even then — the expected set is DERIVED (typed AND no open blank AND no open promise), never pinned.
    const bound = docs.filter((d) => binding(d, [approved(d)])).map((d) => d.key)
    const typedKeys = docs.filter((d) => d.approvalContractType !== null).map((d) => d.key)
    const eligible = docs.filter((d) => d.approvalContractType !== null && ready(d)).map((d) => d.key)
    check(`J2 STRICTER (B-22, the clause map): an exact approved, active, named-approver row binds exactly the ${eligible.length} of the ${typedKeys.length} typed documents that hold no open blank and no open promise (${bound.join(", ") || "none"}) and none of the other ${docs.length - eligible.length}`,
      typedKeys.length > 0 && bound.join() === eligible.join(), { bound, eligible, typedKeys })
    const unnamed = docs.filter((d) => d.approvalContractType !== null && !ready(d)).filter((d) => {
      const why = String(agreement.legalDocumentBinding(d, [approved(d)]).reason ?? ""), b = blanksOf(d), u = unrecordedOf(d)
      return !(b.length ? b.every((x) => why.includes(x)) : u.length ? u.every((x) => why.includes(x)) : (d.openPromises ?? []).every((p: any) => why.includes(p.id)))
    }).map((d) => d.key)
    check("J2 STRICTER every typed document refused for that reason says why: each open blank named, or (no blank left) each platform field the operator's record does not hold, or (none) each open promise by its clause-map row", unnamed.length === 0, unnamed)
    // FIXTURE MOVED: the owner's rule itself (an exact row binds every TYPED document, and only those) is proven on the same texts
    // with their blanks filled and their promises kept — so the approval type stays the one thing that decides.
    const filled = docs.map((d) => filledDoc(d))
    const boundFilled = filled.filter((d) => binding(d, [approved(d)])).map((d) => d.key)
    check(`J2 POSITIVE CONTROL (FIXTURE MOVED: blanks filled, promises kept) with nothing open, an exact approved, active, named-approver row with its approval time binds exactly the ${typedKeys.length} typed documents (${boundFilled.join(", ") || "none"}) and none of the other ${docs.length - typedKeys.length}`,
      filled.every((d) => blanksOf(d).length === 0) && boundFilled.join() === typedKeys.join(), { boundFilled, typedKeys })
    const plantedBlank = filled.filter((d) => d.approvalContractType !== null).map((d) => filledDoc(d, {})).map((d) => { const t = `${d.text}\n\nNotice address: [[PLANTED_BLANK]].`; return { ...d, text: t, sha256: contentHash(t) } })
    check(`J2 POSITIVE CONTROL (planted blank) one blank planted in each of the ${plantedBlank.length} filled typed texts refuses its exact approved row, and the reason names it`,
      plantedBlank.length > 0 && plantedBlank.every((d) => !binding(d, [approved(d)]) && /PLANTED_BLANK/.test(agreement.legalDocumentBinding(d, [approved(d)]).reason)))
    const runTimeElsewhere = filled.filter((d) => d.approvalContractType !== null).map((d) => { const t = `${d.text}\n\n[[BROKERAGE_LEGAL_NAME]]`; return { ...d, text: t, sha256: contentHash(t) } })
    check("J2 POSITIVE CONTROL a field another document fills at run time ([[BROKERAGE_LEGAL_NAME]], the consumer notice's) is an open blank in a document that does not declare it",
      runTimeElsewhere.length > 0 && runTimeElsewhere.every((d) => !binding(d, [approved(d)])) && (agreement.openLegalBlanks?.("[[BROKERAGE_LEGAL_NAME]]", "consumer_privacy_notice") ?? ["x"]).length === 0)
    const promise = { id: "PL-99-99", clause: "a planted promise", today: "Missing — planted", memoStrings: ["B-99"] }
    const plantedPromise = filled.filter((d) => d.approvalContractType !== null).map((d) => ({ ...d, openPromises: [promise] }))
    const unreadMap = filled.filter((d) => d.approvalContractType !== null).map((d) => ({ ...d, openPromises: undefined }))
    check(`J2 POSITIVE CONTROL (planted open promise) one open clause-map promise refuses each of the ${plantedPromise.length} filled typed texts, naming its row and memo string; an unreadable clause map refuses too (fail closed)`,
      plantedPromise.length > 0 && plantedPromise.every((d) => { const r = agreement.legalDocumentBinding(d, [approved(d)]); return !r.binding && /PL-99-99/.test(r.reason) && /B-99/.test(r.reason) }) && unreadMap.every((d) => !binding(d, [approved(d)])))
    // FIXTURE MOVED: the banner is planted in the FILLED texts, so it is the only thing left that can refuse them (stricter than before).
    const planted = filled.map((d) => { const pt = `> **${banner}**\n\n${d.text}`; return { ...d, text: pt, sha256: contentHash(pt) } })
    check(`J2 POSITIVE CONTROL (RULE MOVED; FIXTURE MOVED: planted in the filled texts) the same exact rows for the same ${planted.length} cleared texts with a draft banner planted bind none of them — the binding rule still refuses a draft banner in an approved text`,
      planted.length > 0 && planted.every((d) => !binding(d, [approved(d)])))
  }
  const sub = docs.find((d) => d.key === "subscription_agreement")
  if (sub) {
    // FIXTURE MOVED (B-22): its blanks are filled and its promises kept, so the exact row is still the one thing the control varies.
    const s = filledDoc(sub)
    check("J POSITIVE CONTROL (FIXTURE MOVED: blanks filled) the subscription agreement's banner-free, blank-free words with an exact approved + active + approver row and its approval time DO bind", !isDraftMarked(s.text) && blanksOf(s).length === 0 && binding(s, [approved(s)]))
    const misses: Array<[string, Record<string, unknown>]> = [["another fingerprint", { content_sha256: "0".repeat(64) }], ["another version", { version_label: "v1999-01-01" }], ["not active", { is_active: false }], ["still a draft", { approval_status: "draft" }], ["no approver", { approved_by: null }], ["another document type", { contract_type: "privacy_notice" }], ["no approval time", { approved_at: null }], ["an unreadable approval time", { approved_at: "not a time" }]]
    const leaked = misses.filter(([, over]) => binding(s, [approved(s, over)])).map(([w]) => w)
    check(`J3 every near miss of that row binds nothing (${misses.map(([w]) => w).join(", ")})`, leaked.length === 0, leaked)
  } else check("J3 the subscription agreement is in the set", false)
  const typeless = docs.filter((d) => d.approvalContractType === null)
  // FIXTURE MOVED (B-22): filled and with its promises kept, so the missing approval type is the one ground left — and the reason says so.
  check(`J4 a document with no approval record type (${typeless.length}) cannot bind even banner-free and blank-free with an exact row, and says why (m1353 NOT APPLIED)`, typeless.length > 0 && typeless.every((d) => { const s = filledDoc(d); return blanksOf(s).length === 0 && !binding(s, [approved(s, { contract_type: d.key })]) && !binding(s, [approved(s)]) && /database change/.test(agreement.legalDocumentBinding(s, [approved(s)]).reason) }))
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
  // FIXTURE MOVED (B-22): blanks filled and promises kept, so the approval is still what moves the set into force.
  const boundPersonal = (() => { const b = docs.map((d) => filledDoc(d, { approvalContractType: "subscription_agreement" })); return agreement.legalDocumentState(b, b.map((d) => approved(d)), false) })()
  const askedBound = agreement.documentsNeedingAcknowledgment(boundPersonal, new Map()).map((d: any) => d.key)
  check("K10b POSITIVE CONTROL (FIXTURE MOVED: blanks filled) once a version is approved, a person with no receipt for it IS asked — every personal document, never the organization's",
    askedBound.length === personalKeys.length && personalKeys.every((k) => askedBound.includes(k)) && !askedBound.includes("subscription_agreement"), { askedBound, personalKeys })
  const gate =(state: any, rec: Map<string, string | null>) => agreement.decideSubscriberLegalGate({ state, receipts: rec, tier: "team" })
  const bound = docs.map((d) => filledDoc(d, { approvalContractType: "subscription_agreement" })) // FIXTURE MOVED (B-22): filled, promises kept
  const boundState = agreement.legalDocumentState(bound, bound.map((d) => approved(d)), true)
  const boundRows = agreement.legalReceiptRows(boundState, { ...full(), documentVersions: Object.fromEntries(bound.map((d) => [d.key, d.versionLabel])) }, { email: "e", ip_address: null, user_agent: null }) as any[]
  const g1 = gate(draftState, new Map()), g2 = gate(prodState, receipts), g3 = gate(boundState, new Map()), g4 = gate(boundState, new Map(boundRows.map((r) => [r.tos_version, r.content_sha256])))
  check("K11 the account gate: outside production it proceeds, labeled not binding; in production an unapproved set is HELD even with receipts",
    g1.proceed && g1.binding === false && !g2.proceed && g2.held === true && /Nothing was created/.test(g2.error))
  check("K11 POSITIVE CONTROL (FIXTURE MOVED: blanks filled) an all-approved set in production refuses a signer with no receipts (not held) and admits one holding every receipt, as binding",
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
    // R4 (legal r4, P2.4) — the brokerage's agreement after a legal-name change, driven through the same status read. The owner of
    // record may sign it (a link to Billing); an agent seat of the same brokerage is told who signs it and is offered no button; a
    // person who owes nothing of their own is offered no accept button either (a click could never clear the agreement — no loop).
    {
      const B4 = "00000000-0000-4000-8000-0000000004b1", TPL4 = "00000000-0000-4000-8000-0000000004b2"
      const AG4 = { id: "00000000-0000-4000-8000-0000000004b3", email: "agent-r4@example.test" }
      const signer = T("users").find((u) => u.email === "signer@example.test")
      const receiptsBefore = T("platform_tos_acceptances").length
      const prior = { brokerage: signer?.brokerage_id ?? null, brokerages: mem.tables.brokerages, sigs: mem.tables.tenant_contract_signatures, tpls: T("platform_contract_templates").length, users: T("users").length }
      if (signer) signer.brokerage_id = B4
      mem.tables.brokerages = [...(mem.tables.brokerages ?? []), { id: B4, name: "Beta Realty LLC" }]
      mem.tables.platform_contract_templates.push({ id: TPL4, contract_type: "subscription_agreement", is_active: true, version_label: "v-r4-banner", approval_status: "approved", updated_at: "2027-01-01T00:00:00.000Z" })
      mem.tables.tenant_contract_signatures = [{ id: "00000000-0000-4000-8000-0000000004b4", brokerage_id: B4, template_id: TPL4, signed_at: "2026-12-01T00:00:00.000Z", signatory: { legal_entity: { name: "Alpha Realty LLC" } } }]
      // The agent holds the same personal receipts as the owner, so the agreement is the only thing outstanding for either.
      mem.tables.users.push({ id: AG4.id, email: AG4.email, user_type: "agent", platform_role: null, brokerage_id: B4 })
      for (const r of T("platform_tos_acceptances").filter((x) => x.email === "signer@example.test")) mem.tables.platform_tos_acceptances.push({ ...r, id: undefined, email: AG4.email })
      G.__C.user = { id: signer?.id, email: "signer@example.test" }
      const own = await quietly(() => tos.checkCurrentUserTosStatusAction())
      G.__C.user = { id: AG4.id, email: AG4.email }
      const ag = await quietly(() => tos.checkCurrentUserTosStatusAction())
      const agRow = T("users").find((u) => u.id === AG4.id); if (agRow) agRow.user_type = "broker_owner"
      const agPromoted = await quietly(() => tos.checkCurrentUserTosStatusAction())
      G.__C.user = null
      check("R4 (P2.4) after a legal-name change the owner of record is asked to sign the agreement again, with a link to Billing, and is offered no accept button (nothing of their own is owed)",
        own.ok && own.needsAcceptance === true && own.personalAcceptance === false && own.agreement?.canSign === true && own.agreement?.href === "/dashboard/admin/billing" && /signed as "Alpha Realty LLC"/.test(own.agreement?.title ?? ""), own)
      check("R4 (P2.4) an AGENT seat of the same brokerage sees no accept button and cannot sign it: told who signs it, nothing for it to click",
        ag.ok && ag.needsAcceptance === true && ag.personalAcceptance === false && ag.agreement?.canSign === false, ag)
      check("R4 (P2.4) CONTROL the same person on a seat that may obligate the brokerage is offered the signature (the seat is what decides)", agPromoted.ok && agPromoted.agreement?.canSign === true, agPromoted)
      if (signer) signer.brokerage_id = prior.brokerage
      mem.tables.brokerages = prior.brokerages; mem.tables.tenant_contract_signatures = prior.sigs
      mem.tables.platform_contract_templates.splice(prior.tpls); mem.tables.users.splice(prior.users); mem.tables.platform_tos_acceptances.splice(receiptsBefore)
      if (prior.brokerages === undefined) delete mem.tables.brokerages
      if (prior.sigs === undefined) delete mem.tables.tenant_contract_signatures
    }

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

// ═══ §O THE LEGAL LANE'S PROMISES, DRIVEN (owner, 2026-12-30 "clear the counsel wording"; review of d415cee67) ═══════════════════
// Each promise the cleared set makes that this lane built is driven here, with its adverse case: an approval cannot be recorded
// for a promise the product does not keep; a receipt taken before the approval does not count after it; the earlier versions are
// served exactly and only as recorded; the generator passes only a kept promise; and the biometric retention schedule (B-31)
// withdraws what is due, keeps what is not, acts once, refuses an unreadable read and escalates an overdue destruction once.
// The billing promises (B-02, B-03, the cancellation confirmation) are driven on the billing harness: scripts/wave160-lp2-guard.ts
// 9t-6a to 9t-6h.
async function legalLaneProofs(ctx: { agreement: any; contentHash: (t: string) => string }) {
  const approvalFp = (d: any, values: Record<string, any> = {}) => approvalFingerprintOf(ctx.agreement, d, values)
  const { agreement, contentHash } = ctx
  section("O — the legal lane's promises, driven: the clause-map gate, receipts and the approval time, earlier versions, the generator, the likeness schedule")
  const gen = await load("scripts/generate-platform-legal-texts.ts")
  const texts: any[] = (await load((gen.GENERATED_PATH as string) ?? "lib/legal/platform-legal-texts.generated.ts")).PLATFORM_LEGAL_TEXTS ?? []
  const publishedRec: any[] = (await load((gen.GENERATED_PATH as string) ?? "lib/legal/platform-legal-texts.generated.ts")).PLATFORM_LEGAL_PUBLISHED_VERSIONS ?? []
  const history: any[] = (await load((gen.PREVIOUS_PATH as string) ?? "lib/legal/platform-legal-previous-texts.generated.ts")).PLATFORM_LEGAL_PREVIOUS_TEXTS ?? []

  // ── O1 the clause-map gate on recording an approval ────────────────────────────────────────────────────────────────────────
  const gate = agreement.templatePromiseRefusalIn as ((t: any[], row: any) => string | null) | undefined
  const sub = texts.find((t) => t.key === "subscription_agreement"), priv = texts.find((t) => t.key === "platform_privacy_notice")
  const rowOf = (t: any, type: string, over: Record<string, unknown> = {}) => ({ contract_type: type, version_label: t?.versionLabel, content_sha256: t?.sha256, ...over })
  if (typeof gate === "function" && sub && priv) {
    const privWhy = gate(texts, rowOf(priv, "privacy_notice")) ?? ""
    const privIds: string[] = (priv.openPromises ?? []).map((p: any) => p.id)
    check(`O1 recording the approval of the platform privacy notice is refused while its clause map holds ${privIds.length} open promise(s), each named with its memo string (${privIds.join(", ") || "none"})`,
      privIds.length > 0 && privIds.every((id) => privWhy.includes(id)) && (priv.openPromises ?? []).every((p: any) => p.memoStrings.every((m: string) => privWhy.includes(m))), privWhy)
    const subWhy = gate(texts, rowOf(sub, "subscription_agreement"))
    check(`O1 CONTRAST the subscription agreement, whose clause map records every promise as kept (${(sub.openPromises ?? []).length} open), passes this gate (its blanks are refused by the template rule — §B)`, (sub.openPromises ?? []).length === 0 && subWhy === null, subWhy)
    const planted = texts.map((t) => (t.key === "subscription_agreement" ? { ...t, openPromises: [{ id: "PL-02-99", clause: "planted", today: "Partial — planted", memoStrings: ["B-98"] }] } : t))
    const unread = texts.map((t) => (t.key === "subscription_agreement" ? { ...t, openPromises: undefined } : t))
    const otherText = gate(texts, rowOf(sub, "subscription_agreement", { content_sha256: "0".repeat(64) })) ?? ""
    check("O1 POSITIVE CONTROL a planted open promise is refused by name; an unreadable clause map refuses (fail closed); words other than the published text of that version are refused",
      /PL-02-99/.test(gate(planted, rowOf(sub, "subscription_agreement")) ?? "") && /B-98/.test(gate(planted, rowOf(sub, "subscription_agreement")) ?? "")
      && /could not be read/.test(gate(unread, rowOf(sub, "subscription_agreement")) ?? "") && /not the published text/.test(otherText), otherText)
    check("O1 a type that approves no published document (the consent wordings) is not this gate's: it is not refused here", gate(texts, { contract_type: "consent_wording", version_label: "x", content_sha256: "y" }) === null)
  } else check("O1 templatePromiseRefusalIn and the two typed documents load", false)

  // ── O2 a receipt taken before the approval does not count after it ─────────────────────────────────────────────────────────
  const counts = agreement.legalReceiptCounts as ((d: any, at: any) => boolean) | undefined
  const T = "2026-12-30T12:00:00.000Z", before = "2026-12-30T11:59:59.999Z", after = "2026-12-30T12:00:00.001Z"
  // STRICTER ASSERTION (legal r3, b22: a receipt counts only if taken while that version was ACTIVE): the version now also carries
  // the time it became active (`activeSince`); each case below holds it at the approval time, so only the approval varies.
  check("O2 a receipt for a BINDING version counts only at or after its approval time; no receipt time, or a binding version with no approval time, does not count (asked again)",
    typeof counts === "function" && !counts({ binding: true, approvedAt: T, activeSince: T }, before) && counts({ binding: true, approvedAt: T, activeSince: T }, T) && counts({ binding: true, approvedAt: T, activeSince: T }, after)
    && !counts({ binding: true, approvedAt: T, activeSince: T }, null) && !counts({ binding: true, approvedAt: null, activeSince: T }, after))
  const A2 = "2026-12-31T09:00:00.000Z", between = "2026-12-30T18:00:00.000Z", later = "2026-12-31T09:00:00.001Z"
  check("O2 STRICTER a receipt taken AFTER the approval but BEFORE the version was made active does not count once it is active (asked again); one taken after the activation does; a binding version with no activation time counts no receipt (fail closed)",
    typeof counts === "function" && !counts({ binding: true, approvedAt: T, activeSince: A2 }, between) && counts({ binding: true, approvedAt: T, activeSince: A2 }, later)
    && counts({ binding: true, approvedAt: T, activeSince: A2 }, A2) && !counts({ binding: true, approvedAt: T, activeSince: null }, later) && !counts({ binding: true, approvedAt: T }, later))
  if (sub) {
    const fs = (() => { const t = fillBlanks(String(sub.text)); return { ...sub, approvalContractType: "subscription_agreement", text: t, sha256: contentHash(t), openPromises: [] } })()
    // FIXTURE MOVED (legal r4 P1): the row carries its approval's platform fingerprint (approvalFp above).
    const row = (o: Record<string, unknown>) => [{ contract_type: fs.approvalContractType ?? "subscription_agreement", version_label: fs.versionLabel, content_sha256: fs.sha256, approval_status: "approved", is_active: true, approved_by: "owner-approval-record", approved_at: T, platform_values_sha256: approvalFp(fs), ...o }]
    const since = (o: Record<string, unknown>) => agreement.legalDocumentBinding(fs, row(o))
    const a = since({ updated_at: A2 }), b = since({ updated_at: before }), c = since({})
    check("O2 the version's activation time is read from its ACTIVE approval row: the later of the approval and the row's last write (activation stamps it); a row with no write time still binds but counts no receipt",
      a.binding === true && a.activeSince === A2 && b.binding === true && b.activeSince === T && c.binding === true && c.activeSince === null, { a, b, c })
    const src0 = blankComments(raw("lib/legal/subscription-agreement.ts"))
    // WORDING MOVED (legal r4 P1): the read also names each approval's id, so its platform fingerprint is read for it on its own.
    check("O2 the document-state reader asks the store for that write time on the active approvals it judges",
      /\.select\("id, contract_type, version_label, content_sha256, approval_status, is_active, approved_by, approved_at, updated_at"\)\s*\.in\("contract_type", \[\.\.\.LEGAL_APPROVAL_CONTRACT_TYPES\]\)\.eq\("is_active", true\)/.test(src0)
      && /is_active: true, updated_at: now/.test(src0))
  }
  check("O2 CONTRAST a receipt for a version that binds no one is the labeled acknowledgment it always was (counts at any time)", typeof counts === "function" && counts({ binding: false, approvedAt: null }, before) && counts({ binding: false }, null))
  if (typeof agreement.readLegalReceipts === "function" && typeof agreement.legalReceiptVersionKey === "function" && sub) {
    const doc = { key: sub.key, versionLabel: sub.versionLabel, sha256: sub.sha256 }
    const key = agreement.legalReceiptVersionKey(doc)
    const rows = [
      { email: "early@example.test", tos_version: key, content_sha256: sub.sha256, accepted_at: before },
      { email: "late@example.test", tos_version: key, content_sha256: sub.sha256, accepted_at: after },
      { email: "undated@example.test", tos_version: key, content_sha256: sub.sha256, accepted_at: null },
    ]
    const mem = memSupabase({ platform_tos_acceptances: rows })
    // FIXTURE MOVED (legal r3): the binding document carries its activation time too, held at the approval time.
    const read = async (email: string, binding: boolean) => (await agreement.readLegalReceipts(mem, email, [{ ...doc, binding, approvedAt: binding ? T : null, activeSince: binding ? T : null }])) as Map<string, string | null>
    const [early, late, undated, earlyDraft] = [await read("early@example.test", true), await read("late@example.test", true), await read("undated@example.test", true), await read("early@example.test", false)]
    check("O2 DRIVEN the receipt reader: a person who accepted one millisecond before the approval holds no receipt for the binding version (asked again); one who accepted after holds it; an undated receipt counts for nothing",
      !early.has(key) && late.get(key) === sub.sha256 && !undated.has(key), { early: [...early.keys()], late: [...late.keys()], undated: [...undated.keys()] })
    check("O2 DRIVEN CONTRAST before the version binds anyone, the same early receipt is read (the labeled acknowledgment)", earlyDraft.get(key) === sub.sha256)
    const src = blankComments(raw("lib/legal/subscription-agreement.ts"))
    check("O2 the reader asks the store for the acceptance time it judges (accepted_at is selected; the judgment is legalReceiptCounts)", /\.select\("tos_version, content_sha256, accepted_at"\)/.test(src) && /legalReceiptCounts\(doc, r\.accepted_at\)/.test(src))
  } else check("O2 readLegalReceipts and legalReceiptVersionKey load", false)

  // ── O2b (legal r3, P3) a version stored only as a file binds no one until its words can be read ─────────────────────────────
  const actRefusal = agreement.templateActivationRefusal as ((t: any) => string | null) | undefined
  const accRefusal = agreement.acceptanceRefusal as ((t: any) => string | null) | undefined
  if (typeof actRefusal === "function" && typeof accRefusal === "function") {
    const fileOnly = { approval_status: "approved", body_text: null, body_storage_path: "platform/platform-contracts/a.pdf", content_sha256: "a".repeat(64), is_active: true }
    const spaces = { ...fileOnly, body_text: "   \n  " }
    const withText = { ...fileOnly, body_text: "The agreement, every blank filled.", content_sha256: contentHash("The agreement, every blank filled.") }
    check("O2b a version stored only as a file (or with blank text beside it) cannot be made active or accepted: its words cannot be checked for the banner or blanks (fail closed)",
      /stored only as a file/.test(actRefusal(fileOnly) ?? "") && /stored only as a file/.test(actRefusal(spaces) ?? "") && /stored only as a file/.test(accRefusal(fileOnly) ?? ""))
    check("O2b CONTRAST the same approved row with its words saved beside the file is admitted (the text rules then read them)", actRefusal(withText) === null && accRefusal(withText) === null)
  } else check("O2b templateActivationRefusal and acceptanceRefusal load", false)

  // ── O2c (legal r3, P3) one spelling of an open promise: the product's sentence, said by the staff screen and the generator ──────
  const sentences = agreement.openPromiseSentences as ((p: any[]) => string[]) | undefined
  const listing = stripComments(raw("app/actions/superadmin/subscription-contracts.ts")), genSrc = stripComments(raw("scripts/generate-platform-legal-texts.ts"))
  const manager = stripComments(raw("app/dashboard/superadmin/contracts/subscription-contracts-manager.tsx"))
  const plantedP = [{ id: "PL-99-01", clause: "§9 a planted promise", today: "Missing — planted", memoStrings: ["B-99"] }]
  check("O2c openPromiseSentences is exported and says an open promise in one sentence, naming its row, its clause, its state and its memo string",
    typeof sentences === "function" && sentences(plantedP).length === 1 && /^PL-99-01 \(§9 a planted promise\) is Missing — clearance memo string B-99$/.test(sentences(plantedP)[0]) && sentences([]).length === 0)
  const wiredListing = (src: string) => /open_promises: openPromiseSentences\(published\?\.find\(/.test(src) && /activation_blocker: templateActivationRefusal\(row\) \?\? \(published \? templatePromiseRefusalIn\(published, row\)/.test(src)
  check("O2c the staff contracts screen lists each open promise through it and disables activation for the clause-map reason the door refuses on; the manager renders the list and holds back the approval",
    wiredListing(listing) && /t\.open_promises\.map\(/.test(manager) && /disabled=\{isPending \|\| t\.draft_marked \|\| \(t\.open_promises\?\.length \?\? 0\) > 0\}/.test(manager))
  check("O2c CONTROL the finder sees a listing that spells the promises itself", !wiredListing(listing.replace("openPromiseSentences(published", "((x: any[]) => x.map((p) => p.id))(published")))
  const genUses = (src: string) => /const promises: string\[\] = agreement\.openPromiseSentences\(e\.openPromises\)/.test(src) && !/e\.openPromises\.map\(/.test(src)
  check("O2c the generator's per-document report says the promises through the survivor (its own spelling is gone, a tombstone names the survivor)",
    genUses(genSrc) && /SURVIVOR, lib\/legal\/subscription-agreement\.ts openPromiseSentences/.test(raw("scripts/generate-platform-legal-texts.ts")))
  check("O2c CONTROL the finder sees a report that maps the promises itself", !genUses(genSrc + "\n e.openPromises.map((p) => p.id)"))

  // ── R3B (legal r3b, owner 2026-12-31: "fill in the blanks by using the information based on the account or intake form") ─────
  // A field filled from a record is filled by ONE deterministic filler; a business term is never filled; nothing binds with a blank.
  const fillFn = agreement.fillLegalRunTimeFields as ((t: string, k: string | null, v: Record<string, any>) => { text: string; sha256: string; fields: any[]; missing: Array<{ fieldName: string; group: string }> }) | undefined
  const subVals = agreement.subscriberLegalFieldValues as ((i: any) => Record<string, any>) | undefined
  const renamed = agreement.signedLegalNameChanged as ((s: unknown, n: string | null | undefined) => { signedAs: string; now: string } | null) | undefined
  const runTime = (agreement.LEGAL_RUN_TIME_FIELDS ?? {}) as Record<string, readonly string[]>
  if (typeof fillFn === "function" && typeof subVals === "function" && typeof renamed === "function" && texts.length) {
    const v = (fieldName: string, value: string, sourceField = "a planted record") => ({ fieldName, value, confidence: "high", sourceField })
    // The three groups, DERIVED from the published texts: business terms (still refused by openLegalBlanks with the document's key),
    // subscriber fields and platform fields (what the fill reports missing, by group, when no record is given).
    const groupC = new Set<string>(), groupA = new Set<string>(), groupB = new Set<string>()
    for (const d of texts) {
      for (const b of agreement.openLegalBlanks(d.text, d.key)) groupC.add(b)
      for (const m of fillFn(d.text, d.key, {}).missing) (m.group === "subscriber" ? groupA : groupB).add(m.fieldName)
    }
    check(`R3B the published texts' blanks sort into three groups — ${groupA.size} subscriber (${[...groupA].join(", ")}), ${groupB.size} platform (${[...groupB].join(", ")}), ${groupC.size} business terms (${[...groupC].join(", ") || "none"}) — and no blank is in two`,
      groupA.size > 0 && groupB.size > 0 && [...groupA].every((x) => !groupB.has(x) && !groupC.has(x)) && [...groupB].every((x) => !groupC.has(x)), { groupA: [...groupA], groupB: [...groupB], groupC: [...groupC] })
    const allValues = Object.fromEntries([...groupA, ...groupB, ...groupC].map((n) => [n, v(n, `value of ${n}`)]))
    // STRICTER (legal r3c): the owner approved the business terms, so the published set holds none — the check also runs on each
    // text with a planted business term, so it can never pass because there is nothing left to try.
    const triedC = [...texts, ...texts.map((d) => ({ ...d, text: `${d.text}\n[[SUPER_CAP]]` }))]
    const leftC = triedC.filter((d) => { const before = agreement.openLegalBlanks(d.text, d.key); return before.length === 0 ? false : agreement.openLegalBlanks(fillFn(d.text, d.key, { ...allValues, SUPER_CAP: v("SUPER_CAP", "a planted cap") }).text, d.key).length !== before.length }).map((d) => d.key)
    const plantedTried = triedC.length - texts.length
    check(`R3B a business term is never filled, whatever value is passed for it: every one stays an open blank and keeps its document from binding (${plantedTried} planted business terms tried)`, leftC.length === 0 && plantedTried === texts.length && texts.length > 0, leftC)
    const planted = "Effective: [[EFFECTIVE_DATE]]. Notices: [[PLATFORM_NOTICE_EMAIL]]. Refunds: [[REFUND_POLICY]]."
    const plantedFill = fillFn(planted, "subscription_agreement", { EFFECTIVE_DATE: v("EFFECTIVE_DATE", "January 2, 2027", "the moment of acceptance"), PLATFORM_NOTICE_EMAIL: v("PLATFORM_NOTICE_EMAIL", "notices@platform.example", "platform_settings"), REFUND_POLICY: v("REFUND_POLICY", "a planted refund term") })
    check("R3B POSITIVE CONTROL the filler fills a declared field from its value and keeps the source (the form-fill shape), and the fingerprint is of the filled text — while the business term beside it stays blank",
      plantedFill.text === "Effective: January 2, 2027. Notices: notices@platform.example. Refunds: [[REFUND_POLICY]]." && plantedFill.sha256 === contentHash(plantedFill.text)
      && plantedFill.fields.length === 2 && plantedFill.fields.every((f: any) => f.confidence === "high" && typeof f.sourceField === "string") && plantedFill.missing.length === 0, plantedFill)
    const noValue = fillFn(planted, "subscription_agreement", {})
    check("R3B a declared field with no value is listed missing, by group (the acceptance date the person's own; the notice email the platform's), and left in place — never guessed",
      noValue.missing.map((m) => `${m.fieldName}:${m.group}`).join() === "EFFECTIVE_DATE:subscriber,PLATFORM_NOTICE_EMAIL:platform" && noValue.text === planted, noValue.missing)
    check("R3B a value that is itself a blank or empty fills nothing (no value is invented from it)", fillFn(planted, "subscription_agreement", { EFFECTIVE_DATE: v("EFFECTIVE_DATE", "[[EFFECTIVE_DATE]]"), PLATFORM_NOTICE_EMAIL: v("PLATFORM_NOTICE_EMAIL", "  ") }).missing.length === 2)
    // Binding: a platform field with no record binds no one; the same document with the record binds (approval and all else equal).
    const pd = { key: "subscription_agreement", versionLabel: "v-r3b", text: "Notices go to [[PLATFORM_NOTICE_EMAIL]].", approvalContractType: "subscription_agreement", openPromises: [] as any[] }
    // FIXTURE MOVED (legal r4 P1): the approval carries the fingerprint of the text filled with the notice email it was approved with.
    const pdValues = { PLATFORM_NOTICE_EMAIL: v("PLATFORM_NOTICE_EMAIL", "notices@platform.example", "platform_settings") }
    const pdSha = contentHash(pd.text), pdRow = [{ contract_type: "subscription_agreement", version_label: "v-r3b", content_sha256: pdSha, approval_status: "approved", is_active: true, approved_by: "owner-approval-record", approved_at: "2027-01-01T00:00:00.000Z", updated_at: "2027-01-01T00:00:00.000Z", platform_values_sha256: approvalFp(pd, pdValues) }]
    const noRecord = agreement.legalDocumentBinding({ ...pd, sha256: pdSha }, pdRow)
    check("R3B an approved, active version whose platform field the operator's record does not hold binds no one, and says which field", noRecord.binding === false && /PLATFORM_NOTICE_EMAIL/.test(noRecord.reason), noRecord)
    check("R3B CONTROL the same version with the record holding the field binds (so the record is the one thing that held it)",
      agreement.legalDocumentBinding({ ...pd, sha256: pdSha }, pdRow, { PLATFORM_NOTICE_EMAIL: v("PLATFORM_NOTICE_EMAIL", "notices@platform.example", "platform_settings") }).binding === true)
    // Signing: the agreement is signed FILLED, or refused naming the field; the stored copy verifies against the filled fingerprint.
    const tplText = "Subscription terms. Effective date: [[EFFECTIVE_DATE]]. Notices: [[PLATFORM_NOTICE_EMAIL]]."
    // FIXTURE MOVED (legal r4 P1): the template's approval recorded the platform fingerprint with the notice email below.
    const tpl = { id: "t1", version: 3, version_label: "v-r3b", content_sha256: contentHash(tplText), approval_status: "approved", body_text: tplText, body_storage_path: null, is_active: true, contract_type: "subscription_agreement",
      platform_values_sha256: approvalFp({ text: tplText, key: "subscription_agreement" }, { PLATFORM_NOTICE_EMAIL: v("PLATFORM_NOTICE_EMAIL", "notices@platform.example", "platform_settings") }) }
    const base = { template: tpl, signedName: "Pat Signer", signedTitle: "Broker of Record", signer: { id: "u1", email: "pat@example.test", userType: "broker_owner" }, authority: { authorized: true, basis: ["fixture"], refusal: null, multiLocation: false }, legalEntity: { name: "Alpha Realty LLC" }, ip: null, userAgent: null, now: new Date("2027-01-02T15:00:00.000Z") }
    const sub = subVals({ acceptedAt: base.now, brokerage: { name: "Alpha Realty LLC", email: "privacy@alpha.example" } })
    const refused = agreement.buildAcceptanceRow({ ...base, fieldValues: sub })
    check("R3B a signature whose platform field no record holds is refused, naming the field and that nothing was signed", refused.ok === false && /notice email/.test(refused.error) && /Nothing was signed/.test(refused.error), refused)
    const signed = agreement.buildAcceptanceRow({ ...base, fieldValues: { ...sub, PLATFORM_NOTICE_EMAIL: v("PLATFORM_NOTICE_EMAIL", "notices@platform.example", "platform_settings") } })
    const row = signed.ok ? signed.row as any : null
    check("R3B CONTROL with every declared field on record the signature is built: the stored text is the FILLED text (no blank in it), its fingerprint and each value with its source are recorded, and the version's own fingerprint is kept",
      !!row && row.accepted_body_text === "Subscription terms. Effective date: January 2, 2027. Notices: notices@platform.example." && row.signature?.filled?.text_sha256 === contentHash(row.accepted_body_text)
      && row.content_sha256 === tpl.content_sha256 && row.signature.filled.fields.map((f: any) => `${f.fieldName}<-${f.sourceField}`).join() === "EFFECTIVE_DATE<-the moment of acceptance (UTC date),PLATFORM_NOTICE_EMAIL<-platform_settings", row)
    check("R3B a template that still holds a business term is never signed, filled or not", agreement.buildAcceptanceRow({ ...base, template: { ...tpl, body_text: `${tplText} [[REFUND_POLICY]]`, content_sha256: contentHash(`${tplText} [[REFUND_POLICY]]`) }, fieldValues: { ...sub, PLATFORM_NOTICE_EMAIL: v("PLATFORM_NOTICE_EMAIL", "n@p.example") } }).ok === false)
    // The snapshot: the copy verifies against what was signed; a later record change makes a different fill, never a rewrite.
    const memCopy = (sig: any) => ({ from: (t: string) => { const q: any = { select: () => q, eq: () => q, maybeSingle: async () => ({ data: t === "tenant_contract_signatures" ? sig : { name: t === "brokerages" ? "Alpha Realty LLC" : "Subscription Agreement" }, error: null }) }; return q } })
    const stored = row ? { id: "s1", brokerage_id: "b1", template_id: "t1", signed_name: "Pat Signer", signed_at: base.now.toISOString(), template_version: 3, version_label: "v-r3b", content_sha256: row.content_sha256, accepted_body_text: row.accepted_body_text, accepted_document_path: null, signatory: row.signatory, accepted_ip: null, signature: row.signature } : null
    const okCopy = stored ? await agreement.readAcceptedCopy(memCopy(stored), { signatureId: "s1", brokerage_id: "b1" }) : { ok: false }
    const badCopy = stored ? await agreement.readAcceptedCopy(memCopy({ ...stored, accepted_body_text: stored.accepted_body_text.replace("Alpha", "Beta").replace("January 2", "January 3") }), { signatureId: "s1", brokerage_id: "b1" }) : { ok: true }
    check("R3B the signed copy is handed back verified against the filled fingerprint, its header naming each filled value and its source; an altered stored text is refused",
      okCopy.ok === true && /Filled text sha256: /.test((okCopy as any).copy.body) && /Filled effective date: January 2, 2027 \(from the moment of acceptance/.test((okCopy as any).copy.body) && badCopy.ok === false, { okCopy, badCopy })
    const later = subVals({ acceptedAt: new Date("2027-03-01T00:00:00Z"), brokerage: { name: "Alpha Realty Group LLC" } })
    check("R3B a later account change fills a NEW text (another fingerprint) and leaves the signed row as it was",
      !!row && fillFn(tplText, "subscription_agreement", { ...later, PLATFORM_NOTICE_EMAIL: v("PLATFORM_NOTICE_EMAIL", "notices@platform.example") }).sha256 !== row.signature.filled.text_sha256 && stored?.accepted_body_text === row.accepted_body_text)
    check("R3B a changed legal name is a change (spacing and case are not); no name on either side claims none",
      JSON.stringify(renamed({ legal_entity: { name: "Alpha Realty LLC" } }, "Alpha Realty Group LLC")) === JSON.stringify({ signedAs: "Alpha Realty LLC", now: "Alpha Realty Group LLC" })
      && renamed({ legal_entity: { name: "Alpha  Realty llc" } }, "alpha realty LLC") === null && renamed(null, "Alpha") === null && renamed({ legal_entity: { name: "Alpha" } }, null) === null)
    // The doors, read as stripped source: the tenant is the SESSION's, the fill is the one filler, the banner asks again.
    const door = stripComments(raw("app/actions/admin/subscription-agreement.ts")), tos = stripComments(raw("app/actions/public/tos-acceptance.ts"))
    const doorWired = (d: string) => (d.match(/agreementFieldValues\(supabase, caller as \{ brokerage_id: string \}, /g) ?? []).length === 2 && /\.from\("brokerages"\)\.select\("name, address, address_line2, city, state, zip, email"\)\.eq\("id", caller\.brokerage_id\)/.test(d)
      && /fillLegalRunTimeFields\(tpl\.body_text, "subscription_agreement", values\.values\)/.test(d) && /fieldValues: values\.values/.test(d) && !/input\.brokerageId|input\.brokerage_id/.test(d)
    check("R3B the Billing door fills the agreement on screen and at signing from the SESSION tenant's own brokerage row (twice, each read fresh) and the platform record, through the one filler",
      doorWired(door) && /canSign: canSign && !fill\?\.missing\.length/.test(door) && /signedLegalNameChanged\(existing\.signatory, values\.legalName\)/.test(door))
    check("R3B CONTROL the finder sees a door that takes the tenant from the request", !doorWired(door.replace('.eq("id", caller.brokerage_id).maybeSingle()', '.eq("id", input.brokerageId).maybeSingle()')))
    // WORDING MOVED (legal r4 P2.4): the renamed agreement is returned as its own item (agreement), apart from the person's own
    // documents, so the banner can offer its signature only to a seat that may sign it. R4 drives who sees what.
    const bannerWired = (t: string) => /const renamed = await agreementSignedUnderEarlierName\(svc, user\.email\)/.test(t) && /\|\| !!renamed/.test(t) && /agreement: renamed \? \{ title: renamed\.title, href: renamed\.href, versionLabel: renamed\.versionLabel, canSign \} : null/.test(t)
    check("R3B a brokerage that signed under another legal name is asked again through the re-acceptance banner's status read (needs acceptance, named, linked to Billing)", bannerWired(tos) && /href: "\/dashboard\/admin\/billing"/.test(tos))
    check("R3B CONTROL the finder sees a status read that drops the renamed agreement", !bannerWired(tos.replace("|| !!renamed", "")))
    check("R3B the sign-up acceptance records each document's filled fingerprint and values in its evidence, and refuses a binding document a record cannot fill",
      /filled_text_sha256: fills\.get\(d\.key\)\?\.sha256/.test(tos) && /if \(unfillable\.length\) return \{ ok: false/.test(tos))
    const modelFree = [door, stripComments(raw("lib/storage/platform-contract-document.ts"))].every((t) => !/@\/lib\/(ai|llm|openai|anthropic)|generateText|streamText|chat\.completions/.test(t))
    check("R3B no model writes a value: the doors that read the values import no model client (a deterministic lookup only)", modelFree)
    check("R3B the documents that declare record-filled fields are the published set's own keys (a declared key no document has would fill nothing)", Object.keys(runTime).every((k) => texts.some((d) => d.key === k)), Object.keys(runTime))
  } else check("R3B fillLegalRunTimeFields, subscriberLegalFieldValues and signedLegalNameChanged load", false)

  // ── R3C (legal r3c/r3e, owner 2026-12-31: "Approve the terms"; the company is organized in Florida; "main office is in santa
  // rosa") ─ the approved business terms are written into the texts and no business-term blank is left; the governing law, the
  // courts and the arbitration seat are VALUES on the platform's settings record, never words in a text; the higher liability
  // limit names only the controls the code has; refunds are discretionary beyond those required, never automatic, no 14-day option.
  {
    const loadPlatform = agreement.loadPlatformLegalFieldValues as ((svc: any) => Promise<Record<string, any>>) | undefined
    const fill = agreement.fillLegalRunTimeFields as ((t: string, k: string | null, v: Record<string, any>) => { text: string; missing: Array<{ fieldName: string; group: string }> }) | undefined
    const terms = texts.find((d) => d.key === "platform_terms"), subscription = texts.find((d) => d.key === "subscription_agreement")
    if (typeof loadPlatform === "function" && typeof fill === "function" && terms && subscription) {
      const businessBlanks = (set: any[]) => set.flatMap((d) => agreement.openLegalBlanks(d.text, d.key).map((b: string) => `${d.key}:${b}`))
      const left = businessBlanks(texts)
      check(`R3C the published set holds no business-term blank (the owner approved the terms 2026-12-31): ${left.length} of ${texts.length} documents' blanks are business terms`, left.length === 0, left)
      check("R3C POSITIVE CONTROL the same finder sees a business term planted in the Platform Terms", businessBlanks([{ ...terms, text: `${terms.text} [[SUPER_CAP]]` }]).join() === "platform_terms:SUPER_CAP")
      // The fixture IS the record the integrator applies: the values are read from the migration, never restated here.
      const mig = stripComments(raw("supabase/migrations/m1612-the-platform-company-is-organized-in-florida.sql"))
      const recorded: Record<string, string> = {}
      for (const m of mig.matchAll(/'(stateOfOrganization|mainOfficeCounty|federalDistrictCourt)'\s*,\s*'([^']+)'/g)) recorded[m[1]] = m[2]
      // FIXTURE MOVED (legal r4 P1): the values are written to the company's legal record (platform_settings.legal_record), merged over
      // its other keys, and the brand kit's copies are removed — the marketing brand write can no longer reach them.
      check(`R3C the settings record the integrator applies holds the owner's state, main-office county and federal court as values (${Object.entries(recorded).map(([k, x]) => `${k}=${x}`).join("; ")}), merged over the legal record's other keys, and the brand kit keeps no copy`,
        recorded.stateOfOrganization === "Florida" && recorded.mainOfficeCounty === "Santa Rosa" && /Northern District of Florida$/.test(recorded.federalDistrictCourt ?? "")
        && /legal_record\s*=\s*jsonb_strip_nulls\(coalesce\(legal_record,\s*'\{\}'::jsonb\)\s*\|\|/.test(mig)
        && /product_brand\s*=\s*coalesce\(product_brand,\s*'\{\}'::jsonb\)\s*-\s*'legalName'\s*-\s*'stateOfOrganization'\s*-\s*'mainOfficeCounty'\s*-\s*'federalDistrictCourt'/.test(mig), recorded)
      // FIXTURE MOVED (legal r4 P1): the store the values are read from is the legal record, not the brand kit.
      const brandSvc = (record: unknown) => ({ from: () => ({ select: () => ({ limit: () => ({ maybeSingle: async () => ({ data: { id: "ps-1", legal_record: record, updated_at: null }, error: null }) }) }) }) })
      const stateOnly = await loadPlatform(brandSvc({ stateOfOrganization: recorded.stateOfOrganization }))
      const full = await loadPlatform(brandSvc(recorded))
      const fs1 = fill(terms.text, "platform_terms", stateOnly), fs2 = fill(terms.text, "platform_terms", full)
      const forum = ["GOVERNING_LAW", "VENUE", "FEDERAL_VENUE"]
      check("R3C FLORIDA FIXTURE the state alone fills the governing law (\"the State of Florida\", from stateOfOrganization) and leaves the county and the federal court open in the platform group — neither is guessed from the state",
        /governed by the law of the State of Florida,/.test(fs1.text) && stateOnly.GOVERNING_LAW?.sourceField === "platform_settings.legal_record.stateOfOrganization" /* WORDING MOVED (legal r4 P1): was product_brand */
        && ["VENUE", "FEDERAL_VENUE"].every((n) => fs1.missing.some((m) => m.fieldName === n && m.group === "platform")), fs1.missing)
      check("R3C FLORIDA FIXTURE with the record whole, the arbitration is seated in Santa Rosa County, Florida, and a court claim is heard in the state courts located there or in the United States District Court for the Northern District of Florida — each value naming its record",
        /seated in Santa Rosa County, Florida, and/.test(fs2.text) && /state courts located in Santa Rosa County, Florida, or in the United States District Court for the Northern District of Florida\./.test(fs2.text)
        && !fs2.missing.some((m) => forum.includes(m.fieldName)) && forum.every((n) => /^platform_settings\.legal_record\./.test(full[n]?.sourceField ?? "")) /* WORDING MOVED (legal r4 P1) */, fs2.missing)
      // The documents that take the forum from the record (derived: their declared fields include one) type none of it in. Another
      // text may name a state's own law as an example (the calling terms cite Florida's calling hours) — that is not the forum.
      const placeWords = /Florida|Santa Rosa|Northern District/
      const forumDocs = texts.filter((d) => (runTime[d.key] ?? []).some((f) => forum.includes(f)))
      const typedIn = forumDocs.filter((d) => placeWords.test(d.text)).map((d) => d.key)
      check(`R3C no text that takes its forum from the record (${forumDocs.map((d) => d.key).join(", ")}) types the state, the county or the district in: they reach a reader only from the settings record`, forumDocs.length > 0 && typedIn.length === 0, typedIn)
      check("R3C POSITIVE CONTROL the same finder sees them in the filled Platform Terms", placeWords.test(fs2.text))
      const forumDoc = { key: "platform_terms", versionLabel: "v-r3c", text: "Law: [[GOVERNING_LAW]]. Seat: [[VENUE]]. Court: [[FEDERAL_VENUE]].", approvalContractType: "platform_terms", openPromises: [] as any[] }
      const fdSha = contentHash(forumDoc.text)
      // FIXTURE MOVED (legal r4 P1): the approval recorded the forum it was approved with (the whole Florida record).
      const fdRow = [{ contract_type: "platform_terms", version_label: "v-r3c", content_sha256: fdSha, approval_status: "approved", is_active: true, approved_by: "owner-approval-record", approved_at: "2027-01-01T00:00:00.000Z", updated_at: "2027-01-01T00:00:00.000Z", platform_values_sha256: approvalFp(forumDoc, full) }]
      const noCounty = agreement.legalDocumentBinding({ ...forumDoc, sha256: fdSha }, fdRow, stateOnly)
      check("R3C an approved, active version whose county and federal court the record does not hold binds no one, and names them (fail closed)", noCounty.binding === false && /VENUE/.test(noCounty.reason) && /FEDERAL_VENUE/.test(noCounty.reason), noCounty)
      check("R3C CONTROL the same version with the whole Florida record binds", agreement.legalDocumentBinding({ ...forumDoc, sha256: fdSha }, fdRow, full).binding === true)
      // FIXTURE MOVED (legal r4 P1): the three values are kept by the LEGAL record's one resolver (nextPlatformLegalRecord), which
      // refuses — by name, changing nothing — anything that is not a place or a court name. The brand kit no longer holds them (R4).
      const legalRec = await import("../lib/platform/platform-legal-record")
      const emptyRec = { legalEntityName: null, entityTypeAndState: null, noticeAddress: null, noticeEmail: null, stateOfOrganization: null, mainOfficeCounty: null, federalDistrictCourt: null }
      const keptR = legalRec.nextPlatformLegalRecord(emptyRec, recorded as any)
      const refusedR = legalRec.nextPlatformLegalRecord(keptR.ok ? keptR.record : emptyRec, { mainOfficeCounty: "Santa Rosa'; drop table x;--", federalDistrictCourt: "<b>court</b>", stateOfOrganization: "F1orida" })
      check("R3C the legal record keeps the three values through its one resolver and refuses anything that is not a place or court name, naming each and changing nothing",
        keptR.ok === true && keptR.record.stateOfOrganization === recorded.stateOfOrganization && keptR.record.mainOfficeCounty === recorded.mainOfficeCounty && keptR.record.federalDistrictCourt === recorded.federalDistrictCourt
        && refusedR.ok === false && /state of organization/.test(refusedR.error) && /county of the main office/.test(refusedR.error) && /federal district court/.test(refusedR.error) && /Nothing was changed/.test(refusedR.error), { keptR, refusedR })
      // The higher limit covers a send the platform's own controls should have blocked, and names only the controls the code has.
      // The higher-limit clause and the list it introduces (up to the next paragraph that is not a list item).
      const at = terms.text.indexOf("two times"), higher = (at < 0 ? "" : terms.text.slice(at).split(/\n\n(?!- )/)[0]) as string
      const gate = stripComments(raw("lib/communication/tcpa-gate.ts")), stopGate = stripComments(raw("lib/kernel/compliance/require-contact-consent.ts"))
      const hasControls = (g: string, sg: string) => /checkQuietHours\(/.test(g) && /export\s+(async\s+)?function\s+\w+/.test(sg) && /stop|opt[_-]?out|revok/i.test(sg)
      check("R3C the higher liability limit names a send after a recorded stop request and a send outside the calling hours the Service applies — the two controls the code has (the recorded stop and the calling-hours check)",
        /recorded a stop request/.test(higher) && /outside the calling hours/.test(higher) && hasControls(gate, stopGate), higher.slice(0, 400))
      check("R3C CONTROL the finder fails when the calling-hours check leaves the gate", !hasControls(gate.replace(/checkQuietHours\(/g, "noQuietHours("), stopGate))
      const refunds = (subscription.text.match(/\*\*Refunds\.\*\*[\s\S]*?(?=\n\*\*[A-Z]|\n#|$)/) ?? [""])[0] as string
      const fourteen = (t: string) => /\b(14|fourteen)[- ]days?\b/i.test(t)
      check("R3C the refund terms: through the payment processor to the original payment method, discretionary beyond the refunds the section requires, never automatic, and no 14-day option",
        refunds.length > 0 && /through our payment processor, to the original payment method/.test(refunds) && /at our discretion/.test(refunds) && /No refund is made automatically\./.test(refunds) && !fourteen(refunds), refunds.slice(0, 300))
      check("R3C CONTROL the finder sees a 14-day refund promise planted in the section", fourteen(`${refunds} We refund an annual plan canceled within 14 days.`))
    } else check("R3C loadPlatformLegalFieldValues, the filler and the Platform Terms and Subscription Agreement texts load", false)
  }

  // ── R4 (legal r4, review of a58147f2b P1, P2.4 and P2.5) ─ THE PLATFORM COMPANY'S LEGAL RECORD. The facts that fill the platform's
  // own fields (its legal name, entity type and state, notice address and email, state of organization, main-office county and
  // federal court) are one record, platform_settings.legal_record, changed only by a superadmin after a fresh sign-in, with the old
  // and new value recorded BEFORE the write; the marketing brand door refuses every one of them. An approval records the fingerprint
  // of its text filled with those values; a later change un-binds it (no tenant can accept it) until the owner approves it again,
  // the same value written again does not, and a record that cannot be read fails closed. Driven in memory (SIMULATED).
  section("R4 — the platform legal record: only a superadmin after step-up changes it; an approval binds the platform values it was approved with")
  {
    const brandDoor = await load("app/actions/superadmin/platform-brand.ts")
    const recordDoor = await load("app/actions/superadmin/platform-legal-record.ts")
    const legalRec = await load("lib/platform/platform-legal-record.ts")
    const quiet4 = async <X>(fn: () => Promise<X> | X): Promise<Awaited<X>> => { const e = console.error, w = console.warn; console.error = () => {}; console.warn = () => {}; try { return await fn() } finally { console.error = e; console.warn = w } }
    if (typeof brandDoor.setProductBrandAction === "function" && typeof recordDoor.setPlatformLegalRecordAction === "function" && typeof legalRec.loadPlatformLegalRecord === "function"
      && typeof agreement.approveSubscriptionTemplate === "function" && typeof agreement.readApprovedPlatformFingerprint === "function") {
      // The register rows of packet m1612 cite these ids (docs/operations/WAVE159-OWNER-SQL-PACKETS.md, Code waiting on this packet).
      const ABSENT_RECORD_READ = "R4-m1612-absent-legal_record-read", ABSENT_RECORD_WRITE = "R4-m1612-absent-legal_record-write"
      const ABSENT_FP_READ = "R4-m1612-absent-platform_values_sha256-read", ABSENT_FP_WRITE = "R4-m1612-absent-platform_values_sha256-write"
      const SA = { id: "00000000-0000-4000-8000-0000000004a1", email: "owner@platform.example" }
      const MK = { id: "00000000-0000-4000-8000-0000000004a2", email: "marketing@platform.example" }
      const PS = "00000000-0000-4000-8000-0000000004a3", TPL = "00000000-0000-4000-8000-0000000004a4", AT = "2027-01-01T00:00:00.000Z"
      const FL = { legalEntityName: "Fixture Platform Company LLC", entityTypeAndState: "Florida limited liability company", noticeAddress: "1 Fixture Way, Fixture City, FL 00000",
        noticeEmail: "notices@platform.example", stateOfOrganization: "Florida", mainOfficeCounty: "Santa Rosa", federalDistrictCourt: "United States District Court for the Northern District of Florida" }
      const R4_TEXT = "Subscription terms (fixture). Effective date: [[EFFECTIVE_DATE]]. Notices to us go to [[PLATFORM_NOTICE_EMAIL]]."
      const world = (record: unknown = FL, opts: Record<string, unknown> = {}) => memSupabase({
        users: [{ id: SA.id, email: SA.email, user_type: null, platform_role: "superadmin", brokerage_id: null }, { id: MK.id, email: MK.email, user_type: null, platform_role: "marketing", brokerage_id: null }],
        platform_settings: [{ id: PS, product_brand: { name: "Fixture OS", postalAddress: "1 Mail Way, Fixture City, FL 00000" }, legal_record: record, updated_at: AT, created_at: "2026-01-01T00:00:00.000Z" }],
        platform_contract_templates: [{ id: TPL, name: "Subscription Agreement", contract_type: "subscription_agreement", version: 1, version_label: "v-r4-fixture", body_text: R4_TEXT, body_storage_path: null, content_sha256: contentHash(R4_TEXT), approval_status: "draft", is_active: true, updated_at: AT }],
        superadmin_audit_log: [], platform_role_capability_overrides: [],
      }, { uuidIds: true, ...opts } as any)
      const as4 = async (who: unknown, fn: () => Promise<any>) => { G.__C.user = who; try { return await quiet4(fn) } finally { G.__C.user = null } }
      const fresh = (u: { id: string; email: string }) => ({ ...u, last_sign_in_at: new Date().toISOString() })
      const staleSignIn = (u: { id: string; email: string }) => ({ ...u, last_sign_in_at: "2020-01-01T00:00:00.000Z" })
      const evid = (mm: any, action: string): any[] => (mm.tables.superadmin_audit_log ?? []).filter((r: any) => r.action === action)
      const recordOf = (mm: any) => { const { recordedAt: _stamp, ...rest } = (mm.tables.platform_settings[0]?.legal_record ?? {}) as Record<string, unknown>; return rest }
      const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)
      const docOf = () => ({ key: "subscription_agreement", versionLabel: "v-r4-fixture", text: R4_TEXT, sha256: contentHash(R4_TEXT), approvalContractType: "subscription_agreement", openPromises: [] as any[] })
      const bindIn = async (mm: any, rows?: any[]) => agreement.legalDocumentBinding(docOf(), rows ?? [{ ...mm.tables.platform_contract_templates[0] }], await agreement.loadPlatformLegalFieldValues(mm))
      const prevMem = G.__C.mem
      const m = world(); G.__C.mem = m

      // (1) a marketing seat cannot write a legal field
      const mkLegal = await as4(fresh(MK), () => brandDoor.setProductBrandAction({ stateOfOrganization: "Delaware" }))
      const mkName = await as4(fresh(MK), () => brandDoor.setProductBrandAction({ legalName: "Another Company LLC" }))
      const mkRecord = await as4(fresh(MK), () => recordDoor.setPlatformLegalRecordAction({ change: { stateOfOrganization: "Delaware" }, readAt: null }))
      check("R4 a MARKETING seat cannot change a legal field: the brand door refuses the state of organization and the legal name, naming each, and the legal record's own door refuses the seat; the record is as it was and nothing is recorded",
        mkLegal?.ok === false && /stateOfOrganization/.test(mkLegal.error) && /legal record/.test(mkLegal.error) && mkName?.ok === false && /legalName/.test(mkName.error)
        && mkRecord?.ok === false && /superadmin/i.test(mkRecord.error) && same(recordOf(m), FL) && evid(m, "platform_legal_record.change").length === 0, { mkLegal, mkName, mkRecord })
      const mkBrand = await as4(fresh(MK), () => brandDoor.setProductBrandAction({ name: "Fixture OS Two" }))
      const storedBrand = (m.tables.platform_settings[0].product_brand ?? {}) as Record<string, unknown>
      const legalKeysInBrand = ["legalName", ...legalRec.PLATFORM_LEGAL_RECORD_KEYS].filter((k) => k in storedBrand)
      check("R4 CONTROL the same marketing seat saves the brand itself (so what refused above is the legal-field rule, not the seat); the stored brand holds no legal key, and the legal name the brand shows is read from the legal record",
        mkBrand?.ok === true && storedBrand.name === "Fixture OS Two" && legalKeysInBrand.length === 0 && mkBrand.brand?.legalName === FL.legalEntityName && same(recordOf(m), FL), { mkBrand, legalKeysInBrand })
      const brandSrc = stripComments(raw("app/actions/superadmin/platform-brand.ts"))
      const brandRefuses = (src: string) => /const legalKeys = \["legalName", \.\.\.PLATFORM_LEGAL_RECORD_KEYS\]\.filter\(/.test(src) && /if \(legalKeys\.length\) return \{ ok: false/.test(src) && /product_brand: storedProductBrand\(next\)/.test(src)
      check("R4 CONTROL the brand door's refusal is read from the one key list (the record's), and a door that writes the brand unstripped is caught", brandRefuses(brandSrc) && !brandRefuses(brandSrc.split("product_brand: storedProductBrand(next)").join("product_brand: next")))

      // (2) the record's door: superadmin, step-up, evidence first, compare-and-set
      const noStep = await as4(staleSignIn(SA), () => recordDoor.setPlatformLegalRecordAction({ change: { noticeEmail: "legal@platform.example" }, readAt: null }))
      check("R4 a superadmin whose session is not fresh (no recent sign-in, no second factor) is refused, and nothing is written or recorded",
        noStep?.ok === false && same(recordOf(m), FL) && evid(m, "platform_legal_record.change").length === 0, noStep)
      const appr = await quiet4(() => agreement.approveSubscriptionTemplate(m, { templateId: TPL, actorUserId: SA.id, note: "Approved by the owner (fixture), 2027-01-01" }))
      const fp1 = m.tables.platform_contract_templates[0].platform_values_sha256
      const b0 = await bindIn(m)
      check("R4 the approval door records the fingerprint of the text filled with the platform's values as they stand, and the approved version binds",
        appr?.ok === true && /^[0-9a-f]{64}$/.test(String(fp1 ?? "")) && b0.binding === true, { appr, fp1, b0 })
      const mNo = world({ ...FL, noticeEmail: null })
      const apprNo = await quiet4(() => agreement.approveSubscriptionTemplate(mNo, { templateId: TPL, actorUserId: SA.id, note: "Approved by the owner (fixture), 2027-01-01" }))
      check("R4 an approval is refused while the legal record does not hold a platform field the text names, naming it, and nothing is approved",
        apprNo?.ok === false && /PLATFORM_NOTICE_EMAIL/.test(apprNo.error) && /Nothing was approved/.test(apprNo.error) && mNo.tables.platform_contract_templates[0].approval_status === "draft", apprNo)
      const again = await as4(fresh(SA), () => recordDoor.setPlatformLegalRecordAction({ change: { noticeEmail: "NOTICES@platform.example", stateOfOrganization: "Florida" }, readAt: null }))
      const b1 = await bindIn(m)
      check("R4 the SAME values written again change nothing: no write, no evidence, and the approved version still binds",
        again?.ok === true && again.changed?.length === 0 && evid(m, "platform_legal_record.change").length === 0 && same(recordOf(m), FL) && m.tables.platform_settings[0].legal_record?.recordedAt === undefined && b1.binding === true, { again, b1 })
      const staleRead = await as4(fresh(SA), () => recordDoor.setPlatformLegalRecordAction({ change: { noticeEmail: "legal@platform.example" }, readAt: "2026-06-01T00:00:00.000Z" }))
      check("R4 a change made from an older copy of the record is refused and writes nothing (compare-and-set on the record's own stamp)",
        staleRead?.ok === false && /changed since/.test(staleRead.error) && same(recordOf(m), FL) && evid(m, "platform_legal_record.change").length === 0, staleRead)
      const mRef = world(FL, { refuse: { superadmin_audit_log: "permission denied for table superadmin_audit_log" } }); G.__C.mem = mRef
      const noEv = await as4(fresh(SA), () => recordDoor.setPlatformLegalRecordAction({ change: { noticeEmail: "legal@platform.example" }, readAt: null }))
      check("R4 a change whose evidence cannot be recorded is not made: the evidence is written BEFORE the change", noEv?.ok === false && /could not be recorded/.test(noEv.error) && same(recordOf(mRef), FL), noEv)
      G.__C.mem = m

      // (3) a changed value un-binds; the owner's approval again binds; Florida → Delaware
      const moved = await as4(fresh(SA), () => recordDoor.setPlatformLegalRecordAction({ change: { noticeEmail: "legal@platform.example" }, readAt: null }))
      const ev = evid(m, "platform_legal_record.change")[0], rc = evid(m, "platform_legal_record.updated")[0]
      check("R4 a superadmin after a fresh sign-in changes a value: the evidence names who, the old value and the new one, a receipt follows the write, and the record holds the new value with its own stamp",
        moved?.ok === true && moved.changed?.length === 1 && moved.changed[0].key === "noticeEmail" && ev?.actor_user_id === SA.id && ev?.details?.changed?.[0]?.from === "notices@platform.example"
        && ev?.details?.changed?.[0]?.to === "legal@platform.example" && !!rc && m.tables.platform_settings[0].legal_record?.noticeEmail === "legal@platform.example" && typeof m.tables.platform_settings[0].legal_record?.recordedAt === "string", { moved, ev })
      const b2 = await bindIn(m)
      check("R4 the change UN-BINDS the version approved with the old value: it binds no one, saying the record changed since its approval", b2.binding === false && /legal record has changed since this version was approved/.test(b2.reason), b2)
      const signBase = { template: { ...m.tables.platform_contract_templates[0] }, signedName: "Pat Signer", signedTitle: "Broker of Record", signer: { id: "u1", email: "pat@example.test", userType: "broker_owner" },
        authority: { authorized: true, basis: ["fixture"], refusal: null, multiLocation: false }, legalEntity: { name: "Alpha Realty LLC" }, ip: null, userAgent: null, now: new Date("2027-01-02T15:00:00.000Z") }
      const eff = { EFFECTIVE_DATE: { fieldName: "EFFECTIVE_DATE", value: "January 2, 2027", confidence: "high", sourceField: "the moment of acceptance" } }
      const signMoved = agreement.buildAcceptanceRow({ ...signBase, fieldValues: { ...(await agreement.loadPlatformLegalFieldValues(m)), ...eff } })
      const signFl = agreement.buildAcceptanceRow({ ...signBase, fieldValues: { ...(await agreement.loadPlatformLegalFieldValues(world(FL))), ...eff } })
      check("R4 no tenant can accept it: the signature is refused with that reason and nothing is signed; CONTROL with the values it was approved with the same version is signed",
        signMoved.ok === false && /has changed since this version was approved/.test(signMoved.error) && /Nothing was signed/.test(signMoved.error) && signFl.ok === true, { signMoved, signFl: signFl.ok })
      const reAppr = await quiet4(() => agreement.approveSubscriptionTemplate(m, { templateId: TPL, actorUserId: SA.id, note: "Approved again by the owner (fixture), 2027-01-03" }))
      const b3 = await bindIn(m)
      check("R4 the owner's approval again, in the product, records the new fingerprint and the version binds again", reAppr?.ok === true && b3.binding === true && m.tables.platform_contract_templates[0].platform_values_sha256 !== fp1, b3)
      const forumDoc = { key: "platform_terms", versionLabel: "v-r4-forum", text: "Law: [[GOVERNING_LAW]]. Seat: [[VENUE]]. Court: [[FEDERAL_VENUE]].", approvalContractType: "platform_terms", openPromises: [] as any[] }
      const flValues = await agreement.loadPlatformLegalFieldValues(world(FL))
      const deValues = await agreement.loadPlatformLegalFieldValues(world({ ...FL, stateOfOrganization: "Delaware", mainOfficeCounty: "New Castle", federalDistrictCourt: "United States District Court for the District of Delaware" }))
      const fRow = [{ contract_type: "platform_terms", version_label: "v-r4-forum", content_sha256: contentHash(forumDoc.text), approval_status: "approved", is_active: true, approved_by: "owner-approval-record", approved_at: AT, updated_at: AT, platform_values_sha256: approvalFp(forumDoc, flValues) }]
      const fb = (vals: any) => agreement.legalDocumentBinding({ ...forumDoc, sha256: contentHash(forumDoc.text) }, fRow, vals)
      check("R4 Florida becomes Delaware on the record: the Platform Terms approved with Florida's law and courts bind no one (the text with its blanks open is the same); CONTROL with Florida they bind",
        fb(deValues).binding === false && /changed since/.test(fb(deValues).reason) && fb(flValues).binding === true, { de: fb(deValues), fl: fb(flValues).binding })
      const noFp = agreement.legalDocumentBinding(docOf(), [{ ...m.tables.platform_contract_templates[0], platform_values_sha256: null }], await agreement.loadPlatformLegalFieldValues(m))
      check("R4 an approval that records no platform fingerprint (made before the record existed) binds no one until the owner approves it again", noFp.binding === false && /does not record the platform company's values/.test(noFp.reason), noFp)

      // (4) the record missing or unreadable: fail closed (m1612 NOT APPLIED — the register rows cite these)
      const approvedRow = [{ ...m.tables.platform_contract_templates[0] }]
      const noCol = world(FL, { missingColumns: { platform_settings: ["legal_record"] } })
      const readNoCol = await legalRec.loadPlatformLegalRecord(noCol)
      const gone = await bindIn(world(null), approvedRow), noRow = await bindIn(memSupabase({ platform_settings: [] }), approvedRow), colGone = await bindIn(noCol, approvedRow)
      check(`${ABSENT_RECORD_READ}: with the legal record missing — no record, no settings row, or its column not yet added (m1612) — the approved version binds no one, naming the field; the read's refusal names the column`,
        [gone, noRow, colGone].every((b) => b.binding === false && /PLATFORM_NOTICE_EMAIL/.test(b.reason)) && readNoCol.ok === false && /column "legal_record"/.test(readNoCol.error), { gone, noRow, colGone, readNoCol })
      G.__C.mem = noCol
      const writeNoCol = await as4(fresh(SA), () => recordDoor.setPlatformLegalRecordAction({ change: { noticeEmail: "legal@platform.example" }, readAt: null }))
      const getNoCol = await as4(fresh(SA), () => recordDoor.getPlatformLegalRecordAction())
      check(`${ABSENT_RECORD_WRITE}: with no legal_record column the change is refused in words naming the column, nothing is written or recorded, and the contracts page shows the same refusal`,
        writeNoCol?.ok === false && /column "legal_record"/.test(writeNoCol.error) && /Nothing was changed/.test(writeNoCol.error) && evid(noCol, "platform_legal_record.change").length === 0 && getNoCol?.ok === false && /legal_record/.test(getNoCol.error), { writeNoCol, getNoCol })
      G.__C.mem = m
      const fpNoCol = world(FL, { missingColumns: { platform_contract_templates: ["platform_values_sha256"] } })
      const fpRead = await quiet4(() => agreement.readApprovedPlatformFingerprint(fpNoCol, TPL))
      const signNoFp = agreement.buildAcceptanceRow({ ...signBase, template: { ...signBase.template, platform_values_sha256: fpRead }, fieldValues: { ...(await agreement.loadPlatformLegalFieldValues(m)), ...eff } })
      const signDoor = stripComments(raw("app/actions/admin/subscription-agreement.ts"))
      check(`${ABSENT_FP_READ}: with no platform_values_sha256 column the approval's fingerprint reads as none recorded, so the tenant's signature is refused in words and nothing is signed (the sign door and the view both read it)`,
        fpRead === null && signNoFp.ok === false && /does not record the platform company's values/.test(signNoFp.error)
        && /platform_values_sha256: await readApprovedPlatformFingerprint\(supabase, active\.id\)/.test(signDoor) && /approvedPlatformValuesRefusal\(tpl\.body_text, "subscription_agreement", await readApprovedPlatformFingerprint\(supabase, tplId\), values\.values\)/.test(signDoor), { fpRead, signNoFp })
      const apprNoCol = await quiet4(() => agreement.approveSubscriptionTemplate(fpNoCol, { templateId: TPL, actorUserId: SA.id, note: "Approved by the owner (fixture), 2027-01-01" }))
      check(`${ABSENT_FP_WRITE}: with no platform_values_sha256 column the approval is refused in words naming the column, and the version stays unapproved (never approved without its fingerprint)`,
        apprNoCol?.ok === false && /column "platform_values_sha256"/.test(apprNoCol.error) && /Nothing was approved/.test(apprNoCol.error) && fpNoCol.tables.platform_contract_templates[0].approval_status === "draft", apprNoCol)

      // (5) P2.5: the entity type and state and the notice email have a store, and are filled from it — fail closed while blank
      const fullVals = await agreement.loadPlatformLegalFieldValues(world(FL)), blankVals = await agreement.loadPlatformLegalFieldValues(world({ ...FL, entityTypeAndState: null, noticeEmail: null }))
      check("R4 (P2.5) PLATFORM_ENTITY_TYPE_AND_STATE and PLATFORM_NOTICE_EMAIL are filled from the legal record, naming it; with either blank, neither is guessed",
        fullVals.PLATFORM_ENTITY_TYPE_AND_STATE?.value === FL.entityTypeAndState && fullVals.PLATFORM_ENTITY_TYPE_AND_STATE?.sourceField === "platform_settings.legal_record.entityTypeAndState"
        && fullVals.PLATFORM_NOTICE_EMAIL?.sourceField === "platform_settings.legal_record.noticeEmail" && !blankVals.PLATFORM_ENTITY_TYPE_AND_STATE && !blankVals.PLATFORM_NOTICE_EMAIL, { fullVals, blankVals })
      const nr = legalRec.nextPlatformLegalRecord
      const empty7 = Object.fromEntries(legalRec.PLATFORM_LEGAL_RECORD_KEYS.map((k: string) => [k, null]))
      check("R4 (P2.5) the record refuses an entity type that starts with an article (the text reads \"a [[PLATFORM_ENTITY_TYPE_AND_STATE]]\"), a state that is not one of the fifty or the District of Columbia, and an address that is not one mailbox",
        nr(empty7, { entityTypeAndState: "a Florida limited liability company" }).ok === false && nr(empty7, { stateOfOrganization: "Puerto Rico" }).ok === false && nr(empty7, { noticeEmail: "two@a.example, b@c.example" }).ok === false
        && nr(empty7, { stateOfOrganization: "District of Columbia", entityTypeAndState: "Delaware corporation", noticeEmail: "Legal@Platform.Example" }).ok === true)

      // (6) P2.4: re-signing is keyed on the signature chain, never the name — A → B → A is signed three times; a second click once
      const sql1611 = stripComments(raw("supabase/migrations/m1611-a-subscription-agreement-is-signed-again-under-a-new-legal-name.sql"))
      const idx = /create unique index if not exists (\w+)\s+on public\.tenant_contract_signatures \(brokerage_id, template_id, \(coalesce\(signature ->> '(\w+)', ''\)\)\)/.exec(sql1611)
      const chainKey = idx ? ["brokerage_id", "template_id", `signature->>${idx[2]}`] : null
      check("R4 (P2.4) m1611 keys one signature after each earlier one (brokerage, template, the signature it follows) — not the signed name", !!idx && idx[2] === "supersedes_signature_id" && !/legal_entity/.test(sql1611.split("create unique index")[1] ?? "legal_entity"), idx?.[0])
      const nowVals = { ...(await agreement.loadPlatformLegalFieldValues(m)), ...eff }
      const signAs = (name: string, follows: string | null) => agreement.buildAcceptanceRow({ ...signBase, template: { ...m.tables.platform_contract_templates[0] }, legalEntity: { name }, supersedesSignatureId: follows, fieldValues: nowVals })
      const chain = async (key: string[]) => {
        const db = memSupabase({ tenant_contract_signatures: [] }, { uuidIds: true, unique: { tenant_contract_signatures: [key] } } as any)
        const ins = async (name: string, follows: string | null) => { const b: any = await signAs(name, follows); if (!b.ok) return { error: { message: b.error } } as any; return db.from("tenant_contract_signatures").insert({ brokerage_id: "b-r4", template_id: TPL, signed_by: "u1", ...b.row }).select("id").single() }
        const a1 = await ins("Alpha Realty LLC", null), b1x = await ins("Beta Realty LLC", a1.data?.id ?? null), a2 = await ins("Alpha Realty LLC", b1x.data?.id ?? null), dup = await ins("Alpha Realty LLC", b1x.data?.id ?? null)
        return { rows: db.tables.tenant_contract_signatures.length, a1: a1.error?.code ?? "ok", b1: b1x.error?.code ?? "ok", a2: a2.error?.code ?? "ok", dup: dup.error?.code ?? "ok", follows: db.tables.tenant_contract_signatures.map((r: any) => r.signature?.supersedes_signature_id ?? null) }
      }
      const onChain = chainKey ? await chain(chainKey) : null
      check("R4 (P2.4) A → B → A: under m1611's key all three signatures are kept, each naming the one it follows, and a second click of the last re-acceptance is refused (23505) — one recorded",
        !!onChain && onChain.rows === 3 && onChain.a1 === "ok" && onChain.b1 === "ok" && onChain.a2 === "ok" && onChain.dup === "23505" && onChain.follows[0] === null && onChain.follows[1] !== null && onChain.follows[2] !== onChain.follows[1], onChain)
      const onName = await chain(["brokerage_id", "template_id", "signatory->legal_entity->>name"])
      check("R4 (P2.4) CONTROL keyed on the signed name (the first draft of m1611) the name changed back is refused — the defect the chain key removes", onName.a2 === "23505" && onName.rows === 2, onName)
      const doorChain = (d: string) => /\.order\("signed_at", \{ ascending: false \}\)\s*\.limit\(1\)/.test(d) && /supersedesSignatureId: existing\?\.id \?\? null/.test(d) && /if \(insErr\?\.code === "23505"\)/.test(d)
      check("R4 (P2.4) the sign door names the brokerage's LATEST signature as the one this follows, and answers a refused duplicate with the one recorded (never a loop, never shown as signed otherwise)",
        doorChain(signDoor) && /Another signature of this agreement was recorded at the same moment/.test(signDoor))
      check("R4 (P2.4) CONTROL the finder sees a door that names no earlier signature", !doorChain(signDoor.replace("supersedesSignatureId: existing?.id ?? null", "supersedesSignatureId: null")))
      // The banner: the accept button only for the person's own documents; the agreement's signature only for a commerce admin.
      const banner = stripComments(raw("app/components/layout/tos-reacceptance-banner.tsx"))
      const bannerSplit = (b: string) => { const acceptAt = b.indexOf("onClick={accept}"), personalAt = b.indexOf("{personalAcceptance && ("), agreementAt = b.indexOf("{agreement && (")
        return personalAt >= 0 && acceptAt > personalAt && agreementAt > acceptAt && (b.match(/onClick=\{accept\}/g) ?? []).length === 1 && /\{agreement\.canSign && \(\s*<a href=\{agreement\.href\}/.test(b)
          && /if \(!r\.ok\) \{ setError\(r\.error \?\? '[^']+'\); return \}/.test(b) }
      check("R4 (P2.4) the banner offers its accept button only for the person's own documents, the agreement's signature (a link to Billing) only where the seat may sign, and a refused accept keeps its error shown and does not re-read or retry",
        bannerSplit(banner))
      check("R4 (P2.4) CONTROL the finder sees a button outside the personal block, and an accept that re-reads after a refusal",
        !bannerSplit(banner.replace("{personalAcceptance && (", "{true && (").replace("{agreement && (", "{agreement && (<button onClick={accept} />) && (")) && !bannerSplit(banner.replace(/if \(!r\.ok\) \{ setError\(r\.error \?\? '([^']+)'\); return \}/, "setError(r.ok ? null : '$1')")))
      G.__C.mem = prevMem
    } else check("R4 the brand door, the legal record's door, the record reader and the approval door load", false)
  }

  // ── R4c (legal r4, P2.3) ─ NO TEXT THE PRODUCT SHOWS SAYS ITS WORDS WAIT FOR COUNSEL. The owner ruled (2026-12-30) "clear the counsel
  // wording"; the review of a58147f2b found two that survived: a net-sheet line ("counsel/owner to confirm") and a visitor-tracking
  // screen ("pending legal review"). BUILT: no scan read product copy before — every earlier check read one named file. This reads
  // every app/ and lib/ source file with its COMMENTS blanked (a tombstone or a WAS note is not copy) and its strings KEPT (the copy
  // is in the strings), and reports file:line. Exclusions are named, with the reason, and published beside the count.
  section("R4c — no screen, message or document the product shows says its words wait for counsel (legal r4, P2.3)")
  {
    const COUNSEL_WAIT = /\bcounsel\s*(?:\/|or|and)\s*(?:the\s+)?owner\s+to\s+confirm|\bpending\s+(?:legal|counsel|attorney|lawyer)\s+review|\bawaiting\s+(?:licensed\s+|legal\s+)?counsel|\bcounsel\s+to\s+confirm|\bcounsel\s+review\s+required|\bpending\s+(?:owner\s*\/\s*)?counsel\s+(?:approval|review)|\bnot\s+(?:yet\s+)?reviewed\s+by\s+(?:licensed\s+)?(?:counsel|an?\s+attorney)|\b(?:legal|counsel)\s+review\s+pending|\bwaits?\s+for\s+(?:licensed\s+)?counsel|\bwaiting\s+(?:for|on)\s+(?:licensed\s+)?counsel/gi
    // Named exclusions — the ONLY lines not judged. Each is a record the product keeps about its own wording, shown on no screen.
    const EXCLUDED: Array<{ file: string; line: RegExp; why: string }> = [
      { file: "lib/kernel/compliance/consent-component.ts", line: /^\s*(?:evidence|counselQuestions):\s*\[/,
        why: "CONSENT_WORDING_STORE's evidence and question lists quote the owner's rulings as given (the 2026-12-09 addendum's own words); the one app reader, app/privacy/request/page.tsx, maps each entry's key only, and no app file names counselQuestions" },
    ]
    const files = ["app", "lib"].flatMap((r) => walk(r, /\.(ts|tsx)$/))
    const hitsIn = (file: string, src: string) => {
      const scan = blankComments(src), lines = src.split("\n"), out: string[] = []
      for (const m of scan.matchAll(COUNSEL_WAIT)) {
        const at = scan.slice(0, m.index).split("\n").length
        if (EXCLUDED.some((x) => x.file === file && x.line.test(lines[at - 1] ?? ""))) continue
        out.push(`${file}:${at} "${m[0]}"`)
      }
      return out
    }
    const hits = files.flatMap((f) => hitsIn(f, raw(f)))
    const excludedCount = files.flatMap((f) => { const scan = blankComments(raw(f)), lines = raw(f).split("\n"); return [...scan.matchAll(COUNSEL_WAIT)].filter((m) => EXCLUDED.some((x) => x.file === f && x.line.test(lines[scan.slice(0, m.index).split("\n").length - 1] ?? ""))) }).length
    check(`R4c no app/ or lib/ text says its words wait for counsel — ${files.length} files read, comments blanked, strings kept; ${excludedCount} line(s) excluded by name (${EXCLUDED.map((x) => x.file).join(", ")}: ${EXCLUDED.map((x) => x.why).join("; ")})`,
      files.length > 1000 && hits.length === 0, hits)
    // POSITIVE CONTROL: the two lines the review found, verbatim from a58147f2b, are each caught; their comment form is not.
    const PRE_FIX_NET_SHEET = 'label: `${st.label} — ${st.citation} (read ${st.retrievedOn}; effective date ${st.effectiveDate ?? "not recorded"}; counsel/owner to confirm). ${st.payerNote ?? "Who pays is set by your contract."}`'
    const PRE_FIX_VISITOR = "<p>Your privacy notice must say that\n              personal links do this — that wording is pending legal review and is not provided here.</p>"
    const caught = (name: string, src: string) => hitsIn(name, src).length
    check("R4c POSITIVE CONTROL the net-sheet line and the visitor-tracking sentence the review found (as they stood at a58147f2b) are each caught, the rendered net sheet's label too; the same words in a comment are not",
      caught("lib/offers/net-sheet-calc.ts", `const x = { ${PRE_FIX_NET_SHEET} }`) === 1 && caught("app/dashboard/admin/visitor-tracking/page.tsx", PRE_FIX_VISITOR) === 1
      && caught("lib/x.ts", "// WAS: counsel/owner to confirm; pending legal review") === 0 && caught("lib/x.ts", "const s = 'Draft — pending counsel review'") === 1 && caught("lib/x.ts", "const s = \"that wait for counsel\"") === 1)
    check("R4c CONTROL an exclusion covers only its named line in its named file: the same quoted words elsewhere in that file, or that line in another file, are caught",
      caught("lib/kernel/compliance/consent-component.ts", "    evidence: ['product draft, COUNSEL REVIEW REQUIRED'],") === 0 && caught("lib/kernel/compliance/consent-component.ts", "    label: 'product draft, COUNSEL REVIEW REQUIRED',") === 1
      && caught("lib/other.ts", "    evidence: ['product draft, COUNSEL REVIEW REQUIRED'],") === 1)
    const storeReaders = files.filter((f) => f.startsWith("app/") && /CONSENT_WORDING_STORE/.test(stripComments(raw(f))))
    const keyOnly = (src: string) => { const uses = stripComments(src).replace(/^import[^\n]*\n/gm, "").match(/CONSENT_WORDING_STORE[^\n]*/g) ?? []
      return uses.length > 0 && uses.every((u) => /^CONSENT_WORDING_STORE\.map\(\(e\) => \w+\(svc, e\.key\)\)\)?$/.test(u)) }
    check("R4c the exclusion's reason holds: no app file names counselQuestions, and every app reader of the consent wording store maps an entry's key only (CONTROL a reader that renders an entry's evidence is caught)",
      files.filter((f) => f.startsWith("app/") && /counselQuestions/.test(stripComments(raw(f)))).length === 0 && storeReaders.length > 0 && storeReaders.every((f) => keyOnly(raw(f)))
      && !keyOnly("const list = CONSENT_WORDING_STORE.map((e) => e.evidence.join(' '))"), storeReaders)
    // P2.3 the resolved wording itself: the net sheet's statute line is an estimate whose amount owed is the settlement statement's;
    // the visitor-tracking screen gives the notice sentence to use, ready to paste.
    const net = stripComments(raw("lib/offers/net-sheet-calc.ts")), vt = stripComments(raw("app/dashboard/admin/visitor-tracking/page.tsx"))
    check("R4c (P2.3) the net sheet's statute line says it is an estimate and that the amount owed is the one on the settlement statement the title or settlement company issues at closing; the visitor-tracking screen gives the privacy-notice sentence to use",
      /An estimate from the statute's rate: the amount owed is the one on the settlement statement the title or settlement company issues at closing\./.test(net)
      && /This sentence says it, and you may use it as\s+written:/.test(vt) && /Opening our website another way does not identify you to us\./.test(vt) && !/pending legal review/.test(vt))
  }

  // ── O3 earlier versions: exactly the recorded ones, verified, never the current one; the page's production rule ───────────
  const prevFn = agreement.previousLegalVersions as ((h: any[], p: any[], c: any[], a?: any[]) => any[]) | undefined
  const listable = agreement.listablePreviousVersions as ((v: any[], b: any) => any[]) | undefined
  if (typeof prevFn === "function" && typeof listable === "function" && texts.length && publishedRec.length) {
    const isCur = (p: any) => texts.some((c) => c.key === p.key && c.versionLabel === p.versionLabel && c.sha256 === p.sha256)
    const expected = publishedRec.filter((p) => !isCur(p))
    const served = prevFn(history, publishedRec, texts)
    check(`O3 every earlier published version (${expected.length} of the ${publishedRec.length} recorded) is served, verified, at its own address, none current, none shown as approved without a record`,
      expected.length > 0 && served.length === expected.length && served.every((v) => !isCur(v) && v.sha256 === contentHash(v.text) && v.href === `/legal?document=${encodeURIComponent(v.key)}&version=${encodeURIComponent(v.versionLabel)}#document` && v.approved === false), { served: served.length, expected: expected.length })
    const tampered = history.map((h, i) => (i === 0 ? { ...h, text: `${h.text} One more sentence.` } : h))
    const unrecorded = [...history, { ...history[0], versionLabel: "v1999-01-01", sha256: history[0]?.sha256 }]
    check("O3 POSITIVE CONTROL a tampered earlier text is not served; a version label the published record never held is not served",
      prevFn(tampered, publishedRec, texts).length === expected.length - 1 && prevFn(unrecorded, publishedRec, texts).length === expected.length && !prevFn(unrecorded, publishedRec, texts).some((v) => v.versionLabel === "v1999-01-01"))
    const subPrev = served.find((v) => v.key === "subscription_agreement")
    const appr = (o: Record<string, unknown> = {}) => [{ contract_type: "subscription_agreement", version_label: subPrev?.versionLabel, content_sha256: subPrev?.sha256, approval_status: "approved", is_active: false, approved_by: "owner-approval-record", approved_at: T, ...o }]
    const flag = (rows: any[]) => prevFn(history, publishedRec, texts, rows).find((v) => v.key === "subscription_agreement")?.approved
    check("O3 an earlier version is marked as having been in force only on a recorded approval of its exact text with approver and time (a replaced, no-longer-active approval counts); no time, no approver or another fingerprint does not",
      !!subPrev && flag(appr()) === true && flag(appr({ approved_at: null })) === false && flag(appr({ approved_by: null })) === false && flag(appr({ content_sha256: "0".repeat(64) })) === false)
    const marked = prevFn(history, publishedRec, texts, appr())
    check("O3 the page's rule: where binding is required only the approved earlier versions are listed; not knowing is treated as required; elsewhere all, labeled",
      listable(marked, true).length === 1 && listable(marked, true)[0]?.key === "subscription_agreement" && listable(marked, undefined).length === 1 && listable(marked, null).length === 1 && listable(marked, false).length === marked.length && marked.length > 1)
    check("O3 the legal page lists earlier versions through that rule (one decision)", /legal\.listablePreviousVersions\(loaded\.previous\.versions, state\?\.bindingRequired\)/.test(blankComments(raw("app/legal/page.tsx"))))
  } else check("O3 previousLegalVersions, listablePreviousVersions and the generated history load", false)

  // ── O4 the generator: only a kept promise passes; the history file is its output ───────────────────────────────────────────
  const xp = gen.extractOpenPromises as ((md: string) => any) | undefined
  if (typeof xp === "function") {
    const doc = (rows: string[]) => `# D\n\n## Clause map\n\n| ID | Clause | Where | Owner | Today |\n|---|---|---|---|---|\n${rows.join("\n")}\n`
    const got = xp(doc(["| PL-01-01 | a | p | `o` | Present |", "| PL-01-02 | b | p | `o` | Present — SIMULATED (case) |", "| PL-01-03 | c | p | `o` | Held — joins at integration (B-11) |", "| PL-01-04 | d | p | `o` | Partial — B-10 to B-12 |", "| PL-01-05 | e | p | `o` | Missing |"]))
    check("O4 STRICTER only a row recorded Present passes: Held, Partial and Missing are open promises, each with the memo strings its row names",
      Array.isArray(got) && got.map((p: any) => p.id).join() === "PL-01-03,PL-01-04,PL-01-05" && got[0].memoStrings.join() === "B-11" && got[1].memoStrings.join() === "B-10,B-11,B-12", got)
    const genSrc = stripComments(raw("scripts/generate-platform-legal-texts.ts"))
    check("O4 POSITIVE CONTROL (Held) the rule before this change (Present or Held passes) applied to the same rows leaves 2 open — the Held row slips through; the rule in force, read from the generator's own code, leaves 3",
      Array.isArray(got) && got.filter((p: any) => !/^(Present|Held)\b/.test(p.today)).length === 2 && got.length === 3 && /if \(\/\^Present\\b\/\.test\(today\)\) continue/.test(genSrc) && !/Present\|Held/.test(genSrc))
    check("O4 a document with no clause map, one with no rows, and one with an unreadable row are each refused — never \"nothing open\"",
      "error" in xp("# D\n") && "error" in xp("# D\n\n## Clause map\n\nNone.\n") && "error" in xp(doc(["| PL-01-01 | a | p | Present |"])))
    const out = typeof gen.generatePlatformLegalTexts === "function" ? gen.generatePlatformLegalTexts(ROOT, contentHash) : { ok: false }
    check(`O4 ${String(gen.PREVIOUS_PATH)} equals the generator's output byte for byte (the earlier texts are generated, never hand-edited)`, out.ok === true && out.previousSource === raw(String(gen.PREVIOUS_PATH)), out.ok ? { stale: true } : out.errors)
    const servedSet = texts.filter((t) => (t.openPromises ?? []).length === 0).map((t) => t.key)
    check("O4 every document of the served set carries its clause-map promises into the module (an array, possibly empty, on each)", texts.length > 0 && texts.every((t) => Array.isArray(t.openPromises)), servedSet)
  } else check("O4 extractOpenPromises loads", false)

  // ── O5 the likeness retention schedule (B-31) ──────────────────────────────────────────────────────────────────────────────
  const vc = await load("lib/did/voice-consent.ts")
  if (typeof vc.likenessRetentionDue === "function" && typeof vc.runLikenessRetentionSweep === "function") {
    const DAY = 86_400_000, NOW = new Date(), ago = (d: number) => new Date(NOW.getTime() - d * DAY).toISOString()
    const TRIG = Number(vc.LIKENESS_RETENTION_TRIGGER_DAYS), ESC = Number(vc.LIKENESS_DESTRUCTION_ESCALATE_DAYS)
    check(`O5 the schedule: destroyed when the release expires, or ${TRIG} days after the last interaction (3 years less the 30-day destruction window), escalated ${ESC} days after a withdrawal`,
      TRIG === 3 * 365 - 30 && Number(vc.LIKENESS_DESTRUCTION_WINDOW_DAYS) === 30 && ESC > 0 && ESC < 30)
    const due = vc.likenessRetentionDue
    check("O5 due: expired → expired; last interaction at the trigger → inactive; one day short → not due; no readable time at all → inactive (fail closed); a future expiry does not count",
      due({ expires_at: ago(1) }, ago(1), NOW) === "expired" && due({ expires_at: null }, ago(TRIG), NOW) === "inactive" && due({ expires_at: null }, ago(TRIG - 1), NOW) === null
      && due({ expires_at: null }, null, NOW) === "inactive" && due({ expires_at: new Date(NOW.getTime() + DAY).toISOString() }, ago(1), NOW) === null)
    check("O5 the latest interaction wins; an unreadable time is ignored", vc.latestInteraction([ago(10), "garbage", ago(3), null]) === ago(3) && vc.latestInteraction(["garbage", null]) === null)
    const over = vc.likenessDestructionOverdue, none = new Map<string, string>()
    check("O5 overdue: a withdrawal ESC days old with no confirmed deletion is overdue; younger, older than a year, provider-confirmed with no task, or every task completed is not; one task still open is",
      over(ago(ESC), { providerVoice: { deleted: false }, humanTaskIds: [] }, none, NOW) === true && over(ago(ESC - 1), { providerVoice: { deleted: false } }, none, NOW) === false
      && over(ago(400), { providerVoice: { deleted: false } }, none, NOW) === false && over(ago(ESC), { providerVoice: { deleted: true }, humanTaskIds: [] }, none, NOW) === false
      && over(ago(ESC), { humanTaskIds: ["t1", "t2"] }, new Map([["t1", "completed"], ["t2", "completed"]]), NOW) === false && over(ago(ESC), { humanTaskIds: ["t1", "t2"] }, new Map([["t1", "completed"], ["t2", "open"]]), NOW) === true)
    // DRIVEN, in memory, through the real withdrawal doors and the real action ledger.
    const T1 = "11111111-0000-4000-8000-0000000000c1", T2 = "11111111-0000-4000-8000-0000000000c2", AG = "cccccccc-0000-4000-8000-0000000000c1"
    const U = (n: number) => `aaaaaaaa-0000-4000-8000-00000000000${n}`
    const release = (id: string, o: Record<string, unknown>) => ({ id, brokerage_id: T1, agent_id: null, elevenlabs_voice_id: null, voice_owner_user_id: U(1), consented_by_user_id: U(1), consented_at: ago(TRIG + 5), created_at: ago(TRIG + 5), provider_verified_at: null, expires_at: null, likeness_ids: [], revoked_at: null, revocation_reach: null, ...o })
    const removed: string[] = []
    const world = (refuse: Record<string, string> = {}) => {
      const m: any = memSupabase({
        agent_voice_consents: [
          release("r-expired", { agent_id: AG, elevenlabs_voice_id: "clone-expired", consented_at: ago(30), created_at: ago(30), expires_at: ago(1), voice_owner_user_id: U(2), consented_by_user_id: U(2) }),
          release("r-idle", { voice_owner_user_id: U(3), consented_by_user_id: U(3) }),
          release("r-recent", { consented_at: ago(10), created_at: ago(10), voice_owner_user_id: U(4), consented_by_user_id: U(4) }),
          release("r-visited", { voice_owner_user_id: U(5), consented_by_user_id: U(5) }),
          release("r-narrated", { elevenlabs_voice_id: "clone-narrated", voice_owner_user_id: U(6), consented_by_user_id: U(6) }),
          release("r-gone", { elevenlabs_voice_id: "clone-gone", revoked_at: ago(ESC + 1), revocation_reach: { providerVoice: { deleted: false }, humanTaskIds: [] } }),
          release("r-gone-done", { elevenlabs_voice_id: "clone-done", revoked_at: ago(ESC + 1), revocation_reach: { humanTaskIds: ["task-done"] } }),
        ],
        users: [...[1, 2, 3, 4, 5, 6].map((n) => ({ id: U(n), brokerage_id: T1, user_type: "agent", last_dashboard_visit_at: n === 5 ? ago(5) : null })), { id: U(7), brokerage_id: T1, user_type: "broker_owner", created_at: ago(900), last_dashboard_visit_at: ago(1) }],
        agents: [{ id: AG, brokerage_id: T1, user_id: U(1), is_active: true }, { id: "cccccccc-0000-4000-8000-0000000000c7", brokerage_id: T1, user_id: U(7), is_active: true }],
        narration_cache: [{ voice_id: "clone-narrated", brokerage_id: T1, last_used_at: ago(2) }, { voice_id: "clone-narrated", brokerage_id: T2, last_used_at: ago(1) }],
        tasks: [{ id: "task-done", brokerage_id: T1, status: "completed" }],
        agent_action_ledger: [], self_heal_events: [], notifications: [],
      }, { uuidIds: true, stampCreatedAt: true, unique: { agent_action_ledger: [["idempotency_key"]] }, refuse })
      const from = m.from.bind(m)
      m.from = (t: string) => { const b: any = from(t); if (t === "agent_action_ledger") { const ins = b.insert.bind(b); b.insert = (p: any, o?: any) => ins(Array.isArray(p) ? p.map((r) => ({ attempts: 1, ...r })) : { attempts: 1, ...p }, o) } return b }
      m.storage = { from: () => ({ list: async (prefix: string) => ({ data: prefix === `${T1}/${AG}` ? [{ name: "s1.wav" }, { name: "s2.wav" }] : [], error: null }), remove: async (paths: string[]) => { removed.push(...paths); return { data: paths.map((name) => ({ name })), error: null } } }) }
      return m
    }
    const quietly = async <X,>(fn: () => Promise<X>): Promise<X> => { const e = console.error, w = console.warn, l = console.log; console.error = console.warn = console.log = () => {}; try { return await fn() } finally { console.error = e; console.warn = w; console.log = l } }
    const m = world()
    const r1: any = await quietly(() => vc.runLikenessRetentionSweep(m, NOW))
    const live = (id: string) => m.tables.agent_voice_consents.find((r: any) => r.id === id)?.revoked_at == null
    const withdrawn = (r1?.withdrawn ?? []).map((w: any) => `${w.rowId}:${w.reason}`).sort().join()
    check("O5 DRIVEN one tick withdraws exactly the expired release and the idle one (through the real doors), and keeps the recent one, the one whose owner visited and the one narrated in that voice in its own account",
      r1?.ok === true && withdrawn === "r-expired:expired,r-idle:inactive" && !live("r-expired") && !live("r-idle") && live("r-recent") && live("r-visited") && live("r-narrated"), { withdrawn, errors: r1?.errors, error: r1?.error })
    check("O5 DRIVEN the withdrawn voice's samples are deleted from its own folder, and each withdrawal is one LEGAL ledger row naming why",
      removed.sort().join() === `${T1}/${AG}/s1.wav,${T1}/${AG}/s2.wav` && m.tables.agent_action_ledger.filter((l: any) => l.action === "voice.retention.withdraw" && l.status === "executed").length === 2, { removed, ledger: m.tables.agent_action_ledger.map((l: any) => `${l.action}:${l.status}`) })
    check("O5 DRIVEN a withdrawal past the escalation age with no confirmed deletion is escalated to platform staff; one whose deletion task is completed is not",
      (r1?.escalated ?? []).includes("r-gone") && !(r1?.escalated ?? []).includes("r-gone-done"), { escalated: r1?.escalated, errors: r1?.errors, ledger: m.tables.agent_action_ledger.map((l: any) => `${l.action}:${l.status}:${l.error ?? ""}`) })
    const ledgerBefore = m.tables.agent_action_ledger.length
    const r2: any = await quietly(() => vc.runLikenessRetentionSweep(m, NOW))
    check("O5 DRIVEN a second tick acts on nothing: no withdrawal, no second escalation, no new ledger row", r2?.ok === true && (r2.withdrawn ?? []).length === 0 && (r2.escalated ?? []).length === 0 && m.tables.agent_action_ledger.length === ledgerBefore, { r2, before: ledgerBefore, after: m.tables.agent_action_ledger.length })
    const cross = world(); cross.tables.narration_cache = [{ voice_id: "clone-narrated", brokerage_id: T2, last_used_at: ago(1) }]
    const r3: any = await quietly(() => vc.runLikenessRetentionSweep(cross, NOW))
    check("O5 DRIVEN ADVERSE narration of the same voice id in ANOTHER account is not this person's interaction: the release is withdrawn", (r3?.withdrawn ?? []).some((w: any) => w.rowId === "r-narrated" && w.reason === "inactive"), r3?.withdrawn)
    const shut: any = await quietly(() => vc.runLikenessRetentionSweep(world({ agent_voice_consents: "SIMULATED: permission denied" }), NOW))
    const shutUsers: any = await quietly(() => vc.runLikenessRetentionSweep(world({ users: "SIMULATED: permission denied" }), NOW))
    check("O5 DRIVEN FAIL CLOSED an unreadable release table or an unreadable last-visit read refuses the tick and says so — never \"nothing due\"",
      shut?.ok === false && /could not be read/.test(shut?.error ?? "") && (shut?.withdrawn ?? []).length === 0 && shutUsers?.ok === false && /last visits could not be read/.test(shutUsers?.error ?? ""), { shut: shut?.error, users: shutUsers?.error })
    // ── O5b SCOPED DESTRUCTION (review of db4715171, P1-1): the schedule destroys a model only when the due row is the person's own
    //    grant and no other live grant — in any tenant — names it; otherwise it closes its own row. Each case has its control.
    const TB2 = "11111111-0000-4000-8000-0000000000c3", SYS = U(9), ahead = (d: number) => new Date(NOW.getTime() + d * DAY).toISOString()
    const calls: string[] = [], faceCalls: string[] = []
    const del = (st: number | "throw" = 200) => async (id: string) => { calls.push(id); if (st === "throw") throw new Error("SIMULATED: provider down"); return { httpStatus: st, body: null } }
    const faceDel = async (id: string) => { faceCalls.push(id); return { httpStatus: 204, body: null } }
    const g = (id: string, o: Record<string, unknown>) => release(id, { agent_id: AG, elevenlabs_voice_id: "voice-V", consented_at: ago(10), created_at: ago(10), ...o })
    const w2 = (rows: any[], extra: Record<string, any[]> = {}) => {
      const m2: any = memSupabase({
        agent_voice_consents: rows,
        users: [{ id: U(1), brokerage_id: T1, user_type: "agent", last_dashboard_visit_at: ago(1) }, { id: SYS, brokerage_id: T1, user_type: "agent", platform_role: "ai_isa_system" }],
        agents: [{ id: AG, brokerage_id: T1, user_id: U(1), is_active: true }],
        brokerages: [{ id: T1, ai_isa_system_user_id: SYS }, { id: TB2, ai_isa_system_user_id: null }],
        narration_cache: [], tasks: [], agent_action_ledger: [], self_heal_events: [], notifications: [], agent_avatar_assets: [], ...extra,
      }, { uuidIds: true, stampCreatedAt: true, unique: { agent_action_ledger: [["idempotency_key"]] } })
      const f2 = m2.from.bind(m2)
      m2.from = (t: string) => { const b: any = f2(t); if (t === "agent_action_ledger") { const ins = b.insert.bind(b); b.insert = (p: any, o?: any) => ins(Array.isArray(p) ? p.map((r) => ({ attempts: 1, ...r })) : { attempts: 1, ...p }, o) } return b }
      m2.storage = { from: () => ({ list: async () => ({ data: [], error: null }), remove: async (p: string[]) => ({ data: p, error: null }) }) }
      return m2
    }
    const liveIn = (mm: any, id: string) => mm.tables.agent_voice_consents.find((r: any) => r.id === id)?.revoked_at == null
    const sweep = (mm: any, at: Date, seams: any) => quietly(() => vc.runLikenessRetentionSweep(mm, at, seams))
    const DAYD = (n: number) => new Date(NOW.getTime() + n * DAY)
    // (1) not before its date — control: the same grant one day past its end is destroyed.
    calls.length = 0
    let mm = w2([g("g-soon", { expires_at: new Date(NOW.getTime() + 60_000).toISOString() })]); await sweep(mm, NOW, { deleteProviderVoice: del() })
    const soonKept = liveIn(mm, "g-soon") && calls.length === 0
    mm = w2([g("g-past", { expires_at: ago(1) })]); await sweep(mm, NOW, { deleteProviderVoice: del() })
    check("O5b NOT BEFORE ITS DATE a grant ending a minute from now is untouched and nothing is deleted; CONTROL the same grant a day past its end is withdrawn and its voice deleted once",
      soonKept && !liveIn(mm, "g-past") && calls.join() === "voice-V", { soonKept, calls })
    // (2) never for another tenant — a staff evidence row in tenant B for the same voice closes only itself.
    calls.length = 0
    mm = w2([g("g-A-live", { expires_at: ahead(200) }), g("e-B", { brokerage_id: TB2, consented_by_user_id: null, voice_owner_user_id: U(8), expires_at: ago(1) })])
    let rr: any = await sweep(mm, NOW, { deleteProviderVoice: del() })
    check("O5b NEVER FOR ANOTHER TENANT tenant B's expired staff evidence row closes ITS OWN row only: tenant A's grant stays live and nothing is deleted at the provider (CONTROL: case 1 deleted when the grant was the person's own and alone)",
      !liveIn(mm, "e-B") && liveIn(mm, "g-A-live") && calls.length === 0 && (rr.withdrawn ?? []).every((w: any) => w.closedOnly === true), { calls, withdrawn: rr.withdrawn })
    // (3) never while any consent is live — the person's own expired grant beside another LIVE grant of the same voice (another tenant).
    calls.length = 0
    mm = w2([g("g-own-expired", { expires_at: ago(1) }), g("g-other-live", { id: "g-other-live", brokerage_id: TB2, expires_at: ahead(100) })])
    rr = await sweep(mm, NOW, { deleteProviderVoice: del() })
    const ownClosed = !liveIn(mm, "g-own-expired") && liveIn(mm, "g-other-live") && calls.length === 0
    const staffSame = w2([g("g-own2", { expires_at: ago(1) }), g("e-same", { consented_by_user_id: null, voice_owner_user_id: null, expires_at: ahead(100) })]); calls.length = 0
    await sweep(staffSame, NOW, { deleteProviderVoice: del() })
    check("O5b NEVER WHILE A CONSENT IS LIVE an expired own grant beside another live grant of the same voice closes its own row and deletes nothing; CONTROL a staff evidence row (never a live consent) does not hold the model back",
      ownClosed && calls.join() === "voice-V" && !liveIn(staffSame, "g-own2"), { ownClosed, calls })
    // (4) the provider account is the platform's one (no tenant key exists to scope to): the deleter the cron binds is the platform key's.
    const matrix = raw("lib/providers/tenancy-matrix.ts"), routeSrc = stripComments(raw("app/api/cron/likeness-retention/route.ts"))
    check("O5b SCOPE the provider account is the platform's (tenancy matrix: elevenlabs and simli platform_metered) and the cron binds the platform deleters, so the any-tenant live-grant read in case 3 is what scopes a deletion",
      /provider: "elevenlabs",\s*models: \["platform_metered"\]/.test(matrix) && /provider: "simli",\s*models: \["platform_metered"\]/.test(matrix) && /elevenLabsVoiceDeleter\(\)/.test(routeSrc) && /deleteSimliFace/.test(routeSrc))
    // (5) a provider failure stays NOT done, retries, and escalates ONCE.
    calls.length = 0
    mm = w2([g("g-fail", { expires_at: ago(1) })])
    await sweep(mm, NOW, { deleteProviderVoice: del(500) })
    const rowF = () => mm.tables.agent_voice_consents.find((r: any) => r.id === "g-fail")
    const pdel = () => mm.tables.agent_action_ledger.find((l: any) => l.action === "voice.retention.provider_delete")
    const t1 = { done: rowF()?.revocation_reach?.retentionSchedule?.pending?.[0]?.deleted, led: pdel()?.status, err: String(pdel()?.error ?? ""), withdrawRow: mm.tables.agent_action_ledger.find((l: any) => l.action === "voice.retention.withdraw") }
    await sweep(mm, DAYD(1), { deleteProviderVoice: del(500) }); await sweep(mm, DAYD(2), { deleteProviderVoice: del(500) })
    const after3 = calls.length
    await sweep(mm, DAYD(3), { deleteProviderVoice: del(500) })
    const r21: any = await sweep(mm, DAYD(21), { deleteProviderVoice: del(500) }), r22: any = await sweep(mm, DAYD(22), { deleteProviderVoice: del(500) })
    const noKey = w2([g("g-nokey", { expires_at: ago(1) })]); await sweep(noKey, NOW, {})
    const k21: any = await sweep(noKey, DAYD(21), {}), k22: any = await sweep(noKey, DAYD(22), {})
    check("O5b PROVIDER FAILURE an HTTP 500 leaves the deletion NOT done (its ledger row failed) and the next ticks retry it; after the ledger's 3 identical failures it stops (no 4th call) and that loop stop is the ONE hand-off — no overdue task on day 21 or 22; CONTROL with no deleter configured one staff task is written and the overdue escalation fires once (day 21, not day 22)",
      t1.done === false && t1.led === "failed" && after3 === 3 && calls.length === 3 && pdel()?.outcome === "loop_stopped" && rowF()?.revocation_reach?.retentionSchedule?.escalated === "ledger_loop_stop"
      && (r21.escalated ?? []).length === 0 && (r22.escalated ?? []).length === 0 && (k21.escalated ?? []).join() === "g-nokey" && (k22.escalated ?? []).length === 0
      && noKey.tables.agent_action_ledger.some((l: any) => l.action === "voice.provider_deletion.task"), { t1, calls: calls.length, outcome: pdel()?.outcome, k21: k21.escalated, k22: k22.escalated, r21: r21.escalated })
    // (5b) legal r4 (P3): the OVERDUE task tells a person to delete the model at the provider (the platform's one account), so it
    // re-checks, like the sweep, for a live grant of the same model in ANY tenant. A grant made after the withdrawal holds it back.
    const reLive = w2([g("g-relive", { expires_at: ago(1) })]); await sweep(reLive, NOW, {})
    reLive.tables.agent_voice_consents.push(g("g-new-live", { id: "g-new-live", brokerage_id: TB2, expires_at: ahead(300) }))
    const rl21: any = await sweep(reLive, DAYD(21), {})
    const overdueTasks = (mm2: any) => (mm2.tables.agent_action_ledger ?? []).filter((l: any) => l.action === "voice.provider_deletion.task" && /^OVERDUE destruction/.test(String(l.detail?.staff ?? "")))
    check("O5b OVERDUE TASK RE-CHECKS a withdrawn release whose model a LIVE grant in another tenant now names is not handed to a person to delete at the provider, and the run says which grant holds it; CONTROL the same release with no live grant IS escalated on day 21 (case 5, g-nokey)",
      (rl21.escalated ?? []).length === 0 && (rl21.errors ?? []).some((e: string) => /g-relive: overdue destruction not escalated/.test(e) && /g-new-live/.test(e)) && overdueTasks(reLive).length === 0
      && !reLive.tables.agent_voice_consents.find((r: any) => r.id === "g-relive")?.revocation_reach?.retentionSchedule?.escalated
      && (k21.escalated ?? []).join() === "g-nokey" && overdueTasks(noKey).length === 1, { escalated: rl21.escalated, errors: rl21.errors, tasks: overdueTasks(reLive).length, control: overdueTasks(noKey).length })
    // (6) a duplicate cron run deletes nothing twice (the ledger's idempotency) — two at once, then a third later.
    calls.length = 0
    mm = w2([g("g-dup", { expires_at: ago(1) })])
    await Promise.all([sweep(mm, NOW, { deleteProviderVoice: del() }), sweep(mm, NOW, { deleteProviderVoice: del() })])
    const twoRuns = calls.length
    await sweep(mm, DAYD(1), { deleteProviderVoice: del() })
    check("O5b DUPLICATE RUN two runs at once make ONE provider call, a later run makes none, and the row stays confirmed deleted; CONTROL case 5 shows a failed key IS re-claimed",
      twoRuns === 1 && calls.length === 1 && mm.tables.agent_voice_consents[0]?.revocation_reach?.retentionSchedule?.pending?.[0]?.deleted === true, { twoRuns, calls: calls.length })
    // (7) the ledger rows record the provider's answer; (8) revoked_by is the schedule's system actor, not the person.
    const okRow = mm.tables.agent_action_ledger.find((l: any) => l.action === "voice.retention.withdraw")
    check("O5b LEDGER EVIDENCE the withdrawal row names provider elevenlabs, the voice id and 'provider_deleted'; CONTROL a failed deletion's rows carry the HTTP status and 'pending' (case 5)",
      okRow?.provider === "elevenlabs" && okRow?.provider_ref === "voice-V" && okRow?.outcome === "withdrawn_for_retention_provider_deleted"
      && /HTTP 500/.test(t1.err) && t1.withdrawRow?.outcome === "withdrawn_for_retention_provider_deletion_pending" && /HTTP 500/.test(String(t1.withdrawRow?.error ?? "")), { okRow, t1 })
    const sysNo = w2([g("g-nosys", { brokerage_id: TB2, expires_at: ago(1) })]); await sweep(sysNo, NOW, {})
    const stampNo = sysNo.tables.agent_voice_consents[0]
    check("O5b REVOKED BY THE SCHEDULE the withdrawal is stamped with the tenant's system actor, never the person; CONTROL an account with no system actor falls back to the person's id AND the row and ledger say the schedule acted",
      mm.tables.agent_voice_consents[0]?.revoked_by_user_id === SYS && mm.tables.agent_voice_consents[0]?.revocation_reach?.retentionSchedule?.revokedBy === "the tenant's system actor (retention schedule)"
      && stampNo?.revoked_by_user_id === U(1) && /no system actor/.test(stampNo?.revocation_reach?.retentionSchedule?.revokedBy ?? ""), { by: mm.tables.agent_voice_consents[0]?.revoked_by_user_id, fallback: stampNo?.revocation_reach?.retentionSchedule })
    // (9) the Simli face-delete seam is CALLED for a Simli face; a face with no deletion call becomes a staff task.
    faceCalls.length = 0; calls.length = 0
    mm = w2([g("g-face", { elevenlabs_voice_id: null, likeness_ids: ["face-S", "did-F"], expires_at: ago(1) })], { agent_avatar_assets: [{ id: "asset-1", brokerage_id: T1, agent_id: AG, simli_face_id: "face-S" }] })
    await sweep(mm, NOW, { deleteSimliFace: faceDel })
    const pend = mm.tables.agent_voice_consents[0]?.revocation_reach?.retentionSchedule?.pending ?? []
    check("O5b SIMLI the face-delete seam is called once for the Simli face and its cached id cleared; CONTROL the D-ID face (no verified deletion call) is a platform-staff task, not a call",
      faceCalls.join() === "face-S" && mm.tables.agent_avatar_assets[0]?.simli_face_id == null && pend.find((p: any) => p.kind === "simli_face")?.deleted === true && !!pend.find((p: any) => p.kind === "did_face")?.taskId, { faceCalls, pend })
    const overS = vc.likenessDestructionOverdue
    check("O5b overdue reads the schedule's record: a closed-own-row release is never overdue; a destroyed one is until every owed deletion is confirmed or its task completed",
      overS(ago(ESC), { retentionSchedule: { scope: "close_own_row", pending: [] } }, none, NOW) === false && overS(ago(ESC), { retentionSchedule: { scope: "destroy", pending: [{ kind: "voice", deleted: true }] } }, none, NOW) === false
      && overS(ago(ESC), { retentionSchedule: { scope: "destroy", pending: [{ kind: "voice", deleted: false }] } }, none, NOW) === true && overS(ago(ESC), { retentionSchedule: { scope: "destroy", pending: [{ kind: "did_face", deleted: false, taskId: "t9" }] } }, new Map([["t9", "completed"]]), NOW) === false)
    const route = stripComments(raw("app/api/cron/likeness-retention/route.ts")), dispatch = stripComments(raw("lib/kernel/cron-dispatch.ts"))
    check("O5 the schedule runs: its cron route calls the sweep and the dispatcher registers the route", /runLikenessRetentionSweep\(/.test(route) && /likeness-retention/.test(dispatch))
  } else check("O5 the likeness retention schedule loads from lib/did/voice-consent.ts", false)
}

main().catch((e) => { console.error(e); console.log(`\n${passed} passed, ${failed + 1} failed`); console.log("WAVE159_L_FAIL"); process.exit(1) })
