#!/usr/bin/env tsx
/**
 * scripts/generate-platform-legal-texts.ts — wave 159, lane 159L (resumed). GENERATES lib/legal/platform-legal-texts.generated.ts.
 *
 * The subscriber legal documents are written for licensed counsel as Markdown under docs/legal/drafts/<version>/. Application
 * code never reads that folder (scripts/wave159-l-guard.ts §C). The one channel from a document to a page is this generator: it
 * copies the block between `<!-- PUBLIC TEXT BEGIN -->` and `<!-- PUBLIC TEXT END -->` of every numbered document, with the
 * document's key, title, version label and Document ID, into ONE generated module, and records the fingerprint of each text —
 * the product's own agreementContentHash (lib/legal/subscription-agreement.ts), never a second hash spelling.
 *
 * A changed public text is a changed version: the receipt a person leaves at sign-up records the version label and this
 * fingerprint, and the re-acceptance banner asks again when either moves. The guard proves the module on disk equals this
 * generator's output, so the module cannot be hand-edited away from the documents counsel reads.
 *
 * Run (writes the module):  NODE_OPTIONS=--max-old-space-size=3072 npx tsx --conditions=react-server scripts/generate-platform-legal-texts.ts
 * Check only (exit 1 on a difference): add --check
 */
import { readFileSync, readdirSync, writeFileSync, existsSync } from "node:fs"
import { join } from "node:path"
import { pathToFileURL } from "node:url"

/** The document set the product serves. A new version of the set is a new folder named here (see its 00 index).
 *  FOLDER MOVED (wave 160, legal lane): v2026-12-07 → v2026-12-30, the set whose counsel wording the owner had cleared on
 *  2026-12-30. Every earlier (document, version) stays in the published record below (append-only), so earlier receipts still read. */
export const LEGAL_SET_FOLDER = "docs/legal/drafts/v2026-12-30"

/**
 * RULE MOVED BY THE OWNER (2026-12-30 clear the counsel wording). The owner ruled: "we have the skills and knowledge of an attorney
 * that specializes in both saas os and real estate so clear the counsel wording". A CLEARED set carries this line on line 1 of its
 * 00 index — and nowhere else, never inside a public text — and its documents carry no draft banner. Clearing the words records no
 * approval: lib/legal/subscription-agreement.ts legalDocumentBinding still binds a version only on the owner's exact approved,
 * active record (and never while a text carries the draft banner). legalFolderCleared below is the ONE definition every guard reads.
 */
export const CLEARED_WORDING_LINE = "Wording cleared 2026-12-30 by owner-directed legal review (attorney skill set; AI-assisted). Not yet binding: binding requires the owner's approval record per §4 step 5. Release gate G159-R3 remains NOT MET until that record exists."
/** The memo a cleared set must hold: every counsel question answered, the product strings, the blanks, the residual risk. */
export const CLEARANCE_MEMO_FILE = "00-CLEARANCE-MEMO.md"
/** Any clearance line (any date), so a public text cannot carry a reworded or re-dated one either. */
const CLEARED_LINE_RE = /Wording cleared \d{4}-\d{2}-\d{2} by owner-directed legal review/i

/** PURE: is `folder` the CLEARED set? Only the folder this generator serves, whose 00-INDEX file's line 1 carries
 *  CLEARED_WORDING_LINE, and which holds the clearance memo. Every other folder is a draft folder (both draft lines stay). */
export function legalFolderCleared(folder: string, fileNames: readonly string[], read: (fileName: string) => string, setFolder: string = LEGAL_SET_FOLDER): boolean {
  if (folder.replace(/\/+$/, "") !== setFolder.replace(/\/+$/, "")) return false
  const index = fileNames.find((n) => /^00-INDEX\b.*\.md$/.test(n))
  if (!index || !fileNames.includes(CLEARANCE_MEMO_FILE)) return false
  return (read(index).split("\n")[0] ?? "").includes(CLEARED_WORDING_LINE)
}
export const GENERATED_PATH = "lib/legal/platform-legal-texts.generated.ts"
const BEGIN = "<!-- PUBLIC TEXT BEGIN -->"
const END = "<!-- PUBLIC TEXT END -->"

export interface ExtractedLegalText { key: string; title: string; versionLabel: string; documentId: string; text: string }

/**
 * WAVE 159 ROUND Y (lane Y9, DG-04 / owner ruling Q4): A PUBLISHED VERSION IS IMMUTABLE. Every (document key, version label) this
 * generator has ever written is recorded, with its text fingerprint, in the module's PLATFORM_LEGAL_PUBLISHED_VERSIONS — and the
 * record is APPEND-ONLY: the generator reads the record already in the module, keeps every entry, adds the new ones, and REFUSES
 * when a document's text changed while its Version: label did not ("any text change produces a new immutable version, even if the
 * marketer calls it the same terms"). The product re-checks the same record at run time (lib/legal/subscription-agreement.ts
 * platformLegalDocuments), so a hand-edited module cannot slip a changed text under a published label either.
 */
export interface PublishedLegalVersion { key: string; versionLabel: string; sha256: string }
const PUBLISHED_HEADER = "export const PLATFORM_LEGAL_PUBLISHED_VERSIONS: readonly PublishedLegalVersion[] = ["

/** PURE: the published record already in a generated module (empty when the module predates the record). */
export function readPublishedVersions(moduleSource: string): PublishedLegalVersion[] {
  const at = moduleSource.indexOf(PUBLISHED_HEADER)
  if (at === -1) return []
  const body = moduleSource.slice(at + PUBLISHED_HEADER.length, moduleSource.indexOf("\n]", at))
  const out: PublishedLegalVersion[] = []
  for (const m of body.matchAll(/\{ key: ("(?:[^"\\]|\\.)*"), versionLabel: ("(?:[^"\\]|\\.)*"), sha256: "([0-9a-f]{64})" \}/g)) {
    out.push({ key: JSON.parse(m[1]), versionLabel: JSON.parse(m[2]), sha256: m[3] })
  }
  return out
}

/** PURE: the record after this run — every earlier entry kept, each new (key, label) appended; a changed text under a published
 *  label is an error naming the document (never an overwrite). */
export function extendPublishedVersions(prior: readonly PublishedLegalVersion[], entries: ReadonlyArray<{ key: string; versionLabel: string; sha256: string }>): { ok: true; published: PublishedLegalVersion[] } | { ok: false; errors: string[] } {
  const published = [...prior]
  const errors: string[] = []
  for (const e of entries) {
    const same = published.filter((p) => p.key === e.key && p.versionLabel === e.versionLabel)
    if (same.some((p) => p.sha256 !== e.sha256)) {
      errors.push(`${e.key}: its public text changed but its Version: label (${e.versionLabel}) did not — a published version is immutable; give the changed text a new Version: label`)
      continue
    }
    if (!same.length) published.push({ key: e.key, versionLabel: e.versionLabel, sha256: e.sha256 })
  }
  return errors.length ? { ok: false, errors } : { ok: true, published }
}

/** PURE: one document's public text and identity, or why it cannot be extracted. */
export function extractPublicText(markdown: string): ExtractedLegalText | { error: string } {
  const head = markdown.split("\n").slice(0, 15).join("\n")
  const title = /^#\s+(.+?)\s*$/m.exec(markdown)?.[1] ?? null
  const versionLabel = /^Version:\s*(\S+)/m.exec(head)?.[1] ?? null
  const documentId = /Document ID:\s*(VIP-LEGAL-[A-Z0-9-]+)/.exec(head)?.[1] ?? null
  const key = /Document key:\s*`([a-z][a-z0-9_]*)`/.exec(head)?.[1] ?? null
  const b = markdown.indexOf(BEGIN), e = markdown.indexOf(END)
  if (!title || !versionLabel || !documentId || !key) return { error: `missing ${[!title && "title", !versionLabel && "Version:", !documentId && "Document ID:", !key && "Document key:"].filter(Boolean).join(", ")}` }
  if (b === -1 || e === -1 || e < b) return { error: "no PUBLIC TEXT BEGIN / END block" }
  if (markdown.indexOf(BEGIN, b + 1) !== -1 || markdown.indexOf(END, e + 1) !== -1) return { error: "more than one PUBLIC TEXT block" }
  const text = markdown.slice(b + BEGIN.length, e).replace(/\r\n?/g, "\n").trim()
  if (!text) return { error: "the PUBLIC TEXT block is empty" }
  if (CLEARED_LINE_RE.test(text.replace(/\s+/g, " "))) return { error: "the PUBLIC TEXT block carries the clearance line, which belongs on line 1 of the 00 index only" }
  return { key, title, versionLabel, documentId, text }
}

/** PURE: the module source for these entries (deterministic — same input, same bytes). */
export function buildGeneratedModule(folder: string, entries: ReadonlyArray<ExtractedLegalText & { sha256: string }>, published: readonly PublishedLegalVersion[] = entries.map((e) => ({ key: e.key, versionLabel: e.versionLabel, sha256: e.sha256 }))): string {
  // WORDING MOVED (2026-12-30, the owner's ruling above CLEARED_WORDING_LINE): the header said every text "is a DRAFT for licensed
  // counsel and carries the draft banner". A cleared set carries no banner, so the header now states the rule that holds for a
  // draft set and a cleared set alike — the binding rule, which is unchanged.
  const lines = [
    `// ${GENERATED_PATH} — GENERATED by scripts/generate-platform-legal-texts.ts. NEVER hand-edited: change the document, then`,
    `// re-run the generator. Source: the PUBLIC TEXT blocks of ${folder} (named in this comment only; no application code reads`,
    "// that folder — scripts/wave159-l-guard.ts proves this file equals the generator's output). No text here binds anyone by being",
    "// here: lib/legal/subscription-agreement.ts legalDocumentBinding binds a version only on the owner's exact approved, active record.",
    "",
    "export interface PlatformLegalText { key: string; title: string; versionLabel: string; documentId: string; sha256: string; text: string }",
    "",
    "export const PLATFORM_LEGAL_TEXTS: readonly PlatformLegalText[] = [",
    ...entries.map((x) => `  { key: ${JSON.stringify(x.key)}, title: ${JSON.stringify(x.title)}, versionLabel: ${JSON.stringify(x.versionLabel)}, documentId: ${JSON.stringify(x.documentId)}, sha256: ${JSON.stringify(x.sha256)},\n    text: ${JSON.stringify(x.text)} },`),
    "]",
    "",
    "// Every version ever published, with its text fingerprint — APPEND-ONLY (the generator keeps every entry and refuses a changed",
    "// text under a published label; lib/legal/subscription-agreement.ts platformLegalDocuments re-checks it at run time).",
    "export interface PublishedLegalVersion { key: string; versionLabel: string; sha256: string }",
    "",
    PUBLISHED_HEADER,
    ...published.map((p) => `  { key: ${JSON.stringify(p.key)}, versionLabel: ${JSON.stringify(p.versionLabel)}, sha256: ${JSON.stringify(p.sha256)} },`),
    "]",
    "",
  ]
  return lines.join("\n")
}

/** Read the folder under `root` and build the module source with the product's hash function. */
export function generatePlatformLegalTexts(root: string, hash: (t: string) => string, folder = LEGAL_SET_FOLDER): { ok: true; source: string; entries: Array<ExtractedLegalText & { sha256: string }> } | { ok: false; errors: string[] } {
  const dir = join(root, folder)
  if (!existsSync(dir)) return { ok: false, errors: [`${folder} does not exist`] }
  const files = readdirSync(dir).filter((f) => /^\d{2}-.+\.md$/.test(f) && !f.startsWith("00-")).sort()
  const errors: string[] = []
  const entries: Array<ExtractedLegalText & { sha256: string }> = []
  for (const f of files) {
    const x = extractPublicText(readFileSync(join(dir, f), "utf8"))
    if ("error" in x) { errors.push(`${f}: ${x.error}`); continue }
    if (entries.some((e) => e.key === x.key)) { errors.push(`${f}: duplicate document key ${x.key}`); continue }
    entries.push({ ...x, sha256: hash(x.text) })
  }
  if (!files.length) errors.push(`${folder} holds no numbered documents`)
  if (errors.length) return { ok: false, errors }
  // The published record already in the module on disk is the history this run extends (append-only), never rewrites.
  const target = join(root, GENERATED_PATH)
  const prior = readPublishedVersions(existsSync(target) ? readFileSync(target, "utf8") : "")
  const record = extendPublishedVersions(prior, entries)
  if (!record.ok) return { ok: false, errors: record.errors }
  return { ok: true, source: buildGeneratedModule(folder, entries, record.published), entries }
}

async function main() {
  const root = process.env.W159L_ROOT || process.cwd()
  const agreement = await import(pathToFileURL(join(root, "lib/legal/subscription-agreement.ts")).href)
  const out = generatePlatformLegalTexts(root, agreement.agreementContentHash)
  if (!out.ok) { console.error(out.errors.join("\n")); process.exit(1) }
  const target = join(root, GENERATED_PATH)
  const current = existsSync(target) ? readFileSync(target, "utf8") : ""
  if (process.argv.includes("--check")) {
    console.log(current === out.source ? `UP TO DATE — ${out.entries.length} documents` : "STALE — re-run the generator")
    process.exit(current === out.source ? 0 : 1)
  }
  writeFileSync(target, out.source)
  for (const e of out.entries) console.log(`${e.documentId}  ${e.key}  ${e.versionLabel}  ${e.sha256}`)
  console.log(`wrote ${GENERATED_PATH} — ${out.entries.length} documents`)
}

if (/generate-platform-legal-texts\.ts$/.test(process.argv[1] ?? "")) main().catch((e) => { console.error(e); process.exit(1) })
