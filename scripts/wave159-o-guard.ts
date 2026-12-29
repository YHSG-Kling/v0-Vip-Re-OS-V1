#!/usr/bin/env tsx
/**
 * scripts/wave159-o-guard.ts — wave 159, lane 159O. THE WAVE 159 OWNER SHEET IS THE CURRENT ONE, BY DERIVATION; THE WAVE 158
 * SHEET IS A DATED RECORD WHOSE CODE GREEN ROW CERTIFIES NOTHING; AND THE WAVE 159 SHEET IS HELD TO THE SAME RULES THE WAVE 158
 * SHEET WAS — by rule and derivation, every absence with a positive control.
 *
 * §A  The current sheet. scripts/release-rules.ts OWNER_ACTION_SHEET is the highest-numbered docs/operations/WAVE<n>-OWNER-
 *     ACTION-SHEET.md (derived here independently from the folder, and DRIVEN on a throwaway folder: numbers compare as numbers,
 *     a packet named like a sheet is not one). Every older sheet with a release-state table is SUPERSEDED, its CODE GREEN row
 *     honest in words (supersededRowHonest) and naming no fresh commit. CODE_GREEN_EXEMPT is the ledger plus every sheet,
 *     nothing else. The go-live board note names the derived sheet. DRIVEN on a throwaway git repository with the REAL sheet
 *     texts and the REAL freshness reader: a sheet-only commit writing the Wave 159 row MET certifies; an older commit, a
 *     non-exempt file after it (the final report, the register) and a superseded row left MET are refused; a later wave's new
 *     sheet is exempt and becomes current the moment it exists.
 * §B  The Wave 159 sheet: the five states named, MET only where the one rule accepts the row; every step's fields present and
 *     IN ORDER; the steps in the sheet's own required order; every After a positive AND a negative read-back, two tenants for
 *     the security and preview steps; no pasted owner SQL; the R6 / MANUAL-E2E lines; every Wave 159 migration FILE (a
 *     directory read — never a list typed here) has a status line naming it whose state equals the file's first line; every
 *     OPEN row of docs/operations/WAVE159-OWNER-ITEMS.md is named on the sheet; everything the superseded sheet carried
 *     (categories, provider rows, "Also" items, derived from that file) is carried.
 * §C  Honesty: no sentence of the sheet or the register says applied / live / connected / verified without a date or a negation
 *     (the ONE finder, release-rules undatedLiveClaims); every Wave 159 migration's first line states one status; a green CI
 *     never sets a live state (DRIVEN); the SECURITY READBACK row quotes the readback's own date and its open items.
 * §D  The PASS 1 skeletons exist with real headings and say PENDING — nothing reads as done.
 *
 * RED AT BASE: W159O_ROOT=<pre-wave tree> runs the same checks against that tree (its rules point at the Wave 158 sheet; there
 * is no Wave 159 sheet; the Wave 158 row reads MET).
 * Honesty: nothing here reads GitHub, the live database or a provider, and nothing is written into the repository (the guard
 * checks `git status` before and after). Every MET in a fixture is a fixture.
 */
import { existsSync, readFileSync, readdirSync, mkdtempSync, writeFileSync, mkdirSync, rmSync } from "node:fs"
import { join, dirname } from "node:path"
import { tmpdir } from "node:os"
import { spawnSync } from "node:child_process"
import { pathToFileURL } from "node:url"

const ROOT = process.env.W159O_ROOT || process.cwd()
let passed = 0, failed = 0
const fails: string[] = []
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; console.log(`  ✓ ${name}`) } else { failed++; fails.push(name); console.log(`  ✗ ${name}${detail !== undefined ? `\n      ${JSON.stringify(detail)?.slice(0, 700)}` : ""}`) }
}
const section = (s: string) => console.log(`\n═══ ${s} ═══`)
const raw = (f: string, root = ROOT) => { if (!f) return ""; const p = join(root, f); try { return existsSync(p) ? readFileSync(p, "utf8") : "" } catch { return "" } }
const load = async (p: string): Promise<any> => { if (!existsSync(join(ROOT, p))) return {}; return import(pathToFileURL(join(ROOT, p)).href).catch(() => ({})) }
const gitStatus = () => spawnSync("git", ["status", "--porcelain"], { cwd: ROOT, encoding: "utf8" }).stdout ?? ""

const W159 = "docs/operations/WAVE159-OWNER-ACTION-SHEET.md"
const W158 = "docs/operations/WAVE158-OWNER-ACTION-SHEET.md"
const REGISTER = "docs/operations/WAVE159-OWNER-ITEMS.md"
const READBACK = "docs/operations/WAVE159-LIVE-SECURITY-READBACK.md"
const LEDGER = "docs/operations/ACTIVATION-CHECKLIST.md"
const SHEET_NAME = /^WAVE(\d+)-OWNER-ACTION-SHEET\.md$/
const FIVE = ["CODE GREEN", "SECURITY READBACK GREEN", "LEGAL/LICENSING READY", "PREVIEW LIVE VERIFIED", "PUBLIC RELEASE AUTHORIZED"]
let lib: any = {}, rules: any = {}

/** This guard's OWN derivation of the newest sheet (independent of release-rules, so the two can be compared). */
function newestSheetHere(root: string): string {
  let names: string[] = []
  try { names = readdirSync(join(root, "docs/operations")) } catch { return "" }
  const best = names.map((n) => ({ n, w: SHEET_NAME.exec(n)?.[1] })).filter((x) => x.w).sort((a, b) => Number(b.w) - Number(a.w))[0]
  return best ? `docs/operations/${best.n}` : ""
}

/** THE SHEET JUDGE — wave158-n's, unchanged in rule: CODE GREEN in full (git freshness); the four live states with no blocker
 *  open (a row may say MET only if the rule would accept it even then). One function for the real sheet and every fixture. */
function judgeSheet(md: string, fresh: ((sha: string) => string) | undefined) {
  const t: Map<string, any> = lib.parseReleaseStateTable(md)
  const firstFour = FIVE.slice(0, 4).map((k) => lib.releaseStateVerdict(k, t.get(k), { openBlockers: [], codeShaFresh: fresh }))
  const pub = lib.releaseStateVerdict("PUBLIC RELEASE AUTHORIZED", t.get("PUBLIC RELEASE AUTHORIZED"), { openBlockers: [], otherStatesMet: firstFour.every((v: any) => v.met), codeShaFresh: fresh })
  const vs = [...firstFour, pub]
  const refused = vs.filter((v: any) => !v.met && t.get(v.key)?.status === "MET").map((v: any) => `${v.key}: ${v.why}`)
  return { named: FIVE.every((k) => t.has(k)), vs, refused, codeGreen: vs[0] }
}
const ROW_OF = (state: string) => new RegExp(`^\\| ${state.replace("/", "\\/")} \\|[^\\n]*$`, "m")
const withRow = (md: string, state: string, cells: string) => md.replace(ROW_OF(state), `| ${state} | ${cells} |`)
const codeGreenMet = (sha: string) => `MET | 2026-12-08 | ci | integrator | head ${sha}: guards run 47700000001 green, both halves; build run 47700000002 green; chain log final line GUARD_EXIT=0`

function tempRepo() {
  const dir = mkdtempSync(join(tmpdir(), "w159o-"))
  const git = (cwd: string, ...a: string[]) => { const r = spawnSync("git", a, { cwd, encoding: "utf8" }); if (r.status !== 0) throw new Error(`git ${a.join(" ")}: ${r.stderr}`); return r.stdout.trim() }
  git(dir, "init", "-q"); git(dir, "config", "user.email", "w159o@example.test"); git(dir, "config", "user.name", "w159o"); git(dir, "config", "commit.gpgsign", "false")
  const commit = (files: Record<string, string>, msg: string) => {
    for (const [f, c] of Object.entries(files)) { mkdirSync(dirname(join(dir, f)), { recursive: true }); writeFileSync(join(dir, f), c) }
    git(dir, "add", "-A"); git(dir, "commit", "-q", "-m", msg); return git(dir, "rev-parse", "HEAD")
  }
  return { dir, git, commit }
}

// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
async function sectionA() {
  section("§A the current sheet is DERIVED (the newest); older sheets are superseded records; the exemption follows the rule")
  const derivedHere = newestSheetHere(ROOT)
  check(`A1 the release rules' current sheet is the highest-numbered sheet in the folder (rules: ${rules.OWNER_ACTION_SHEET || "absent"}; derived here: ${derivedHere || "none"}) and it exists`,
    !!rules.OWNER_ACTION_SHEET && rules.OWNER_ACTION_SHEET === derivedHere && raw(derivedHere).length > 0)
  check("A1 the release rules DERIVE it (ownerSheetsIn exported and OWNER_ACTION_SHEET is its first entry) — not a typed string",
    typeof rules.ownerSheetsIn === "function" && rules.ownerSheetsIn(ROOT)[0] === rules.OWNER_ACTION_SHEET)
  // Positive control: the derivation on a throwaway folder.
  const tmp = mkdtempSync(join(tmpdir(), "w159o-dir-"))
  try {
    mkdirSync(join(tmp, "docs/operations"), { recursive: true })
    for (const n of ["WAVE9-OWNER-ACTION-SHEET.md", "WAVE10-OWNER-ACTION-SHEET.md", "WAVE155-P0-OWNER-ACTION-PACKET.md", "WAVE99-OWNER-ACTION-SHEET.md.bak", "WAVE158-OWNER-ACTION-SHEET.md"]) writeFileSync(join(tmp, "docs/operations", n), "x\n")
    const got = typeof rules.ownerSheetsIn === "function" ? rules.ownerSheetsIn(tmp) : []
    const empty = typeof rules.ownerSheetsIn === "function" ? rules.ownerSheetsIn(join(tmp, "nowhere")) : ["?"]
    check(`A2 POSITIVE CONTROL — on a throwaway folder the derivation orders numbers as numbers (158 > 10 > 9), ignores a packet and a .bak, and returns nothing for a missing folder (${got.map((p: string) => p.split("/").pop()).join(", ")})`,
      got.join("|") === ["WAVE158", "WAVE10", "WAVE9"].map((w) => `docs/operations/${w}-OWNER-ACTION-SHEET.md`).join("|") && empty.length === 0, got)
  } finally { rmSync(tmp, { recursive: true, force: true }) }

  const honest = typeof rules.supersededRowHonest === "function" ? rules.supersededRowHonest : null
  const sup: string[] = Array.isArray(rules.SUPERSEDED_OWNER_SHEETS) ? rules.SUPERSEDED_OWNER_SHEETS : []
  const all: string[] = typeof rules.ownerSheetsIn === "function" ? rules.ownerSheetsIn(ROOT) : []
  const expectSup = all.slice(1).filter((f) => raw(f).includes("<!-- release-states:start -->"))
  check(`A3 the superseded sheets are every older sheet that carries a release-state table (${sup.map((f) => f.split("/").pop()).join(", ") || "none"})`,
    sup.length >= 1 && sup.join("|") === expectSup.join("|") && !sup.includes(rules.OWNER_ACTION_SHEET) && sup.includes(W158) === (rules.OWNER_ACTION_SHEET !== W158), { sup, expectSup })
  const fresh = typeof rules.codeShaFreshness === "function" ? rules.codeShaFreshness(ROOT) : null
  if (honest && fresh && typeof lib.parseReleaseStateTable === "function") {
    for (const f of sup) {
      const r = lib.parseReleaseStateTable(raw(f)).get("CODE GREEN")
      const sha = r ? lib.codeGreenSha(r.evidence) : null
      const fr = sha ? fresh(sha) : "none named"
      check(`A3 ${f.split("/").pop()}: its CODE GREEN row reads NOT MET and says superseded, and the commit it names (${sha?.slice(0, 8) ?? "none"}) is not this tree (${fr})`, honest(r) && fr !== "fresh", r)
    }
  } else check("A3 the superseded-row rule and the freshness reader load", false)
  const w158row = lib.parseReleaseStateTable?.(raw(W158)).get("CODE GREEN")
  check("A4 the Wave 158 row names 250763069d73a6168cb02d70d3b57bfaa5e7a207 as the certified PRE-Wave-159 tree, with its two run ids, and points at the Wave 159 sheet",
    rules.OWNER_ACTION_SHEET === W158 || (/250763069d73a6168cb02d70d3b57bfaa5e7a207/.test(w158row?.evidence ?? "") && /PRE-Wave-159/.test(w158row?.evidence ?? "") && /47193390854/.test(w158row?.evidence ?? "") && /47193390773/.test(w158row?.evidence ?? "") && /WAVE159-OWNER-ACTION-SHEET\.md/.test(w158row?.evidence ?? "")), w158row?.evidence)
  // The prose of a superseded sheet must not keep saying its CODE GREEN "reads MET".
  const STILL_MET = /\bonly CODE GREEN reads MET\b|\bCODE GREEN MET \(written\b|\bCODE GREEN (?:above )?reads MET \(/
  const staleProse = sup.filter((f) => STILL_MET.test(raw(f)))
  check(`A4 no superseded sheet still says, in prose, that its CODE GREEN reads MET (${staleProse.join(", ") || "none"})`, staleProse.length === 0, staleProse)
  check("A4 POSITIVE CONTROL — the finder sees the two sentences the Wave 158 sheet carried before this lane",
    STILL_MET.test("Of the states above only CODE GREEN reads MET (written 2026-12-03), and nothing is deployed.") && STILL_MET.test("| table above | CODE GREEN MET (written 2026-12-03); the other four NOT MET |") && !STILL_MET.test("CODE GREEN was MET from 2026-12-03 to 2026-12-07 and now reads NOT MET"))

  const exempt: string[] = Array.isArray(rules.CODE_GREEN_EXEMPT) ? rules.CODE_GREEN_EXEMPT : []
  check(`A5 CODE_GREEN_EXEMPT is the ledger plus EVERY owner sheet in the tree, and nothing else (${exempt.length} entries)`,
    exempt.includes(LEDGER) && all.length >= 2 && all.every((f) => exempt.includes(f)) && exempt.every((f) => f === LEDGER || /^docs\/operations\/WAVE\d+-OWNER-ACTION-SHEET\.md$/.test(f)), exempt)
  const note = typeof lib.configurationNote === "function" ? lib.configurationNote(9, 9) : ""
  check("A6 the go-live board note (configurationNote, DRIVEN) names the DERIVED current sheet and the five states, prints no GO and no release claim",
    !!rules.OWNER_ACTION_SHEET && note.includes(rules.OWNER_ACTION_SHEET) && FIVE.every((k) => note.includes(k)) && !/\bGO\b/.test(note) && lib.releaseClaimAllowed?.(note, false) === true, note)
  check("A6 POSITIVE CONTROL — a note naming the Wave 158 sheet is caught once the Wave 159 sheet is current",
    rules.OWNER_ACTION_SHEET === W158 || !note.replace(rules.OWNER_ACTION_SHEET, W158).includes(rules.OWNER_ACTION_SHEET))

  if (typeof rules.codeShaFreshness !== "function" || typeof rules.gitFreshness !== "function" || typeof lib.releaseStateVerdict !== "function") { check("A7 the freshness readers and the release-state rule load", false); return }
  const s159 = raw(W159) || "<!-- release-states:start -->\n| CODE GREEN | NOT MET | — | — | — | absent |\n<!-- release-states:end -->\n"
  const s158 = raw(W158)
  const repo = tempRepo()
  try {
    const A0 = repo.commit({ "lib/a.ts": "export const a = 1\n", [W159]: s159, [W158]: s158, [LEDGER]: "ledger\n" }, "A0: older code")
    const A = repo.commit({ "lib/a.ts": "export const a = 2\n" }, "A: the Wave 159 commit the integrator certifies")
    const met = withRow(s159, "CODE GREEN", codeGreenMet(A))
    repo.commit({ [W159]: met, [W158]: `${s158}\n`, [LEDGER]: "ledger, row noted\n" }, "B: write CODE GREEN MET (sheet-only)")
    const fr = rules.codeShaFreshness(repo.dir)
    const pos = judgeSheet(met, fr)
    check(`A7 POSITIVE — the REAL Wave 159 sheet with only its CODE GREEN row rewritten MET, in a sheet-only commit: CODE GREEN reads MET and the sheet passes the rule (${pos.codeGreen?.why})`, pos.codeGreen?.met === true && pos.refused.length === 0 && pos.named, pos.refused)
    check("A7 POSITIVE — the other four states stay NOT MET with CODE GREEN met (a green CI sets no live state)", pos.vs.slice(1).every((v: any) => v.met === false))
    const older = judgeSheet(withRow(s159, "CODE GREEN", codeGreenMet(A0)), fr)
    check("A7 NEGATIVE — the same row naming an OLDER commit is refused", older.codeGreen?.met === false && /OLDER/.test(older.codeGreen?.why ?? ""), older.codeGreen)
    check("A7 NEGATIVE — the Wave 158 row left reading MET is refused in words (supersededRowHonest), even with its old evidence intact",
      !rules.supersededRowHonest({ status: "MET", evidence: "head 250763069d73a6168cb02d70d3b57bfaa5e7a207: guards run 47193390854 green; GUARD_EXIT=0" }) && rules.supersededRowHonest(lib.parseReleaseStateTable(s158).get("CODE GREEN")) === (rules.OWNER_ACTION_SHEET !== W158))
    // A later wave's sheet appears after the certification: exempt (derived from the folder), and it becomes current.
    repo.commit({ "docs/operations/WAVE160-OWNER-ACTION-SHEET.md": "# Wave 160\n" }, "C: the next wave's sheet appears")
    const exemptThere = [LEDGER, ...rules.ownerSheetsIn(repo.dir)]
    check("A7 CONTROL — a later wave's NEW sheet is exempt the moment it exists (the certification stays fresh) and the derivation names it current",
      rules.gitFreshness(repo.dir, A, exemptThere) === "fresh" && rules.ownerSheetsIn(repo.dir)[0] === "docs/operations/WAVE160-OWNER-ACTION-SHEET.md")
    for (const f of ["docs/operations/WAVE159-FINAL-REPORT.md", REGISTER]) {
      const r2 = tempRepo()
      try {
        r2.commit({ "lib/a.ts": "1\n", [W159]: s159 }, "A")
        const cert = r2.git(r2.dir, "rev-parse", "HEAD")
        r2.commit({ [W159]: withRow(s159, "CODE GREEN", codeGreenMet(cert)), [f]: "# after certification\n" }, "B: sheet AND a non-exempt file")
        check(`A7 NEGATIVE — ${f.split("/").pop()} committed with or after the row makes it stale: refused`, rules.codeShaFreshness(r2.dir)(cert) === "stale")
      } finally { rmSync(r2.dir, { recursive: true, force: true }) }
    }
  } catch (e) {
    check("A7 the throwaway-repository proof ran", false, (e as Error).message)
  } finally { rmSync(repo.dir, { recursive: true, force: true }) }
  const real = judgeSheet(raw(rules.OWNER_ACTION_SHEET), fresh ?? undefined)
  check(`A8 the current sheet's CODE GREEN row reads MET only if the rule accepts it against this tree (now: ${real.codeGreen?.met ? "MET" : `NOT MET — ${real.codeGreen?.why}`}; derived)`, real.named && real.refused.length === 0, real.refused)
}

// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
const steps = (doc: string) => doc.split(/^## /m).filter((s) => /^Step \d+ /.test(s))
const FIELD_NAMES = ["Category", "Live today", "Who", "Before", "Do", "After", "Rollback", "Risk and cost", "Unblocks"]
const fieldAt = (step: string, f: string) => { const m = new RegExp(`^- \\*\\*${f}(?: \\([^)]*\\))?:\\*\\*`, "m").exec(step); return m ? m.index : -1 }
const fieldOf = (step: string, f: string) => { const m = new RegExp(`^- \\*\\*${f}(?: \\([^)]*\\))?:\\*\\*([\\s\\S]*?)(?=^- \\*\\*|^- [A-Za-z0-9-]+ status:|^## |(?![\\s\\S]))`, "m").exec(step); return (m?.[1] ?? "").replace(/\s+/g, " ") }
/** RULE — every field present, and in the required order. */
const fieldProblems = (doc: string) => steps(doc).flatMap((s) => {
  const at = FIELD_NAMES.map((f) => fieldAt(s, f))
  const id = s.slice(0, 8).trim()
  const missing = FIELD_NAMES.filter((_, i) => at[i] < 0).map((f) => `${id} lacks ${f}`)
  const order = at.every((n, i) => n < 0 || i === 0 || at.slice(0, i).every((p) => p < 0 || p < n)) ? [] : [`${id}: fields out of order`]
  return [...missing, ...order]
})
const catOf = (s: string) => (/^- \*\*Category:\*\*\s*(.+)$/m.exec(s)?.[1] ?? "").trim()
const PASTED = /\b(ALTER POLICY|CREATE POLICY|DROP POLICY|CREATE OR REPLACE FUNCTION|CREATE TRIGGER|DROP INDEX|INSERT INTO|UPDATE public\.|DELETE FROM|ALTER TABLE|DROP TABLE|REVOKE \w+ ON|GRANT \w+ ON)\b/
const POS = /\bPositive\b[^:\n]{0,40}:/, NEG = /\bNegative\b[^:\n]{0,40}:/

/** A Wave 159 migration: its first line names Wave 159, or its number is above the last migration applied live (the readback's
 *  own `LAST APPLIED LIVE MIGRATION: m<n>` line — never a number typed here) and its first line names no other wave. */
const waveNamedBy = (header: string) => /\bwave (\d+)\b/i.exec(header)?.[1]
function wave159Migrations(root: string): Array<{ name: string; id: string; header: string }> {
  const boundary = Number(/^LAST APPLIED LIVE MIGRATION: m(\d+)\b/m.exec(raw(READBACK, root))?.[1] ?? NaN)
  let names: string[] = []
  try { names = readdirSync(join(root, "supabase/migrations")).filter((f) => /^m\d+-.*\.sql$/.test(f)).sort() } catch { return [] }
  return names.map((name) => ({ name, id: name.split("-")[0], header: raw(`supabase/migrations/${name}`, root).split("\n")[0] }))
    .filter((f) => waveNamedBy(f.header) === "159" || (Number.isFinite(boundary) && Number(f.id.slice(1)) > boundary && waveNamedBy(f.header) === undefined))
}
/** The state a first line states: NOT APPLIED, or APPLIED with its date (an owner approval stamp or an APPLIED LIVE stamp). */
function headerState(h: string): { state: "NOT APPLIED" | "APPLIED"; date?: string } | null {
  const applied = /^-- (?:OWNER APPROVED AND APPLIED|APPLIED LIVE) (\d{4}-\d{2}-\d{2})\b/.exec(h)
  const saysApplied = /\b(?:OWNER APPROVED AND APPLIED|APPLIED LIVE)\b/.test(h), saysNot = /\bNOT APPLIED\b/.test(h)
  if (saysNot && !saysApplied) return { state: "NOT APPLIED" }
  if (applied && !saysNot) return { state: "APPLIED", date: applied[1] }
  return null
}
const STATUS_LINE = /^- (m\d+) status:\s*(NOT APPLIED|(?:OWNER APPROVED AND APPLIED|APPLIED LIVE) (\d{4}-\d{2}-\d{2}))([^\n]*)$/gm
/** RULE — every Wave 159 migration FILE has a status line naming it, whose state equals the file's own first line; a number two
 *  files share is said so on both lines. */
function migrationDisagreements(md: string, files: Array<{ name: string; id: string; header: string }>): string[] {
  const lines = [...md.matchAll(STATUS_LINE)].map((m) => ({ id: m[1], state: m[2].startsWith("NOT") ? "NOT APPLIED" : "APPLIED", date: m[3], text: m[0] }))
  const out: string[] = []
  const count = new Map<string, number>()
  for (const f of files) count.set(f.id, (count.get(f.id) ?? 0) + 1)
  for (const f of files) {
    const h = headerState(f.header)
    const l = lines.find((x) => x.id === f.id && x.text.includes(f.name))
    if (!h) out.push(`${f.name}: its first line states no single status`)
    else if (!l) out.push(`${f.name}: no '- ${f.id} status:' line on the sheet that names the file`)
    else if (l.state !== h.state || (h.date ?? "") !== (l.date ?? "")) out.push(`${f.name}: the sheet says '${l.state}${l.date ? ` ${l.date}` : ""}', the file says '${h.state}${h.date ? ` ${h.date}` : ""}'`)
    else if ((count.get(f.id) ?? 0) > 1 && !/shares its number/.test(l.text)) out.push(`${f.name}: ${f.id} is shared by ${count.get(f.id)} files and its line does not say so`)
  }
  return out
}
/** The register's rows: | ID | Lane | decision | safe behaviour | exposure | Status |. */
function registerRows(md: string) {
  return md.split("\n").filter((l) => /^\| [A-Z]{2}(?:-[A-Za-z0-9]+)*-\d+ \|/.test(l)).map((l) => { const c = l.split("|").slice(1, -1).map((x) => x.trim()); return { id: c[0], cells: c, status: c[c.length - 1] } })
}

async function sectionB() {
  section("§B the Wave 159 sheet — rules, never waypoints")
  const sheet = raw(W159)
  check("B1 the Wave 159 owner sheet exists", sheet.length > 0)
  if (!sheet) return
  const quote = /^Required order[^"]*"([^"]+)"/m.exec(sheet)?.[1] ?? ""
  const phrases = quote.replace(/\.$/, "").split(";").map((s) => s.replace(/\s+/g, " ").trim()).filter(Boolean)
  const probs = fieldProblems(sheet)
  check(`B2 every step (${steps(sheet).length}) names category, live today, who, before, do, after, rollback, risk and cost and what it unblocks — in that order`, steps(sheet).length >= 12 && probs.length === 0, probs)
  const swapped = sheet.replace(/^(- \*\*Who:\*\*[^\n]*\n)((?:  [^\n]*\n)*)(- \*\*Before:\*\*[^\n]*\n)/m, "$3$1$2")
  check("B2 POSITIVE CONTROL — a step with Who and Before swapped, and a step with its Risk and cost removed, are both caught",
    fieldProblems(swapped).some((p) => /out of order/.test(p)) && fieldProblems(sheet.replace(/^- \*\*Risk and cost:\*\*/m, "- Risk and cost:")).some((p) => /lacks Risk and cost/.test(p)))
  const orderOf = (doc: string) => steps(doc).map((s) => phrases.indexOf(catOf(s)))
  const inOrder = (idx: number[]) => idx.every((n, i) => n >= 0 && (i === 0 || n >= idx[i - 1])) && phrases.every((_, p) => idx.includes(p))
  check(`B3 the steps follow the sheet's required order and cover every phrase (${phrases.length} phrases; indices ${orderOf(sheet).join(",")})`, phrases.length >= 12 && inOrder(orderOf(sheet)))
  const parts = sheet.split(/^(?=## Step )/m)
  check("B3 POSITIVE CONTROL — swapping step 1 and step 3 breaks the order", !inOrder(orderOf([parts[0], parts[3], parts[2], parts[1], ...parts.slice(4)].join(""))))
  const noPosNeg = steps(sheet).filter((s) => { const a = fieldOf(s, "After"); return !POS.test(a) || !NEG.test(a) }).map((s) => s.slice(0, 8).trim())
  check("B4 every step's After names the read-back that proves it, positive AND negative", noPosNeg.length === 0, noPosNeg)
  const TWO_TENANT = ["critical Storage/Media policies", "§R.6 if not applied", "seed accounts", "database hardening without a packet", "first preview and actual smoked customer journeys"]
  const noTwo = steps(sheet).filter((s) => TWO_TENANT.includes(catOf(s)) && !(/\btenant A\b/.test(fieldOf(s, "After")) && /\btenant B\b/.test(fieldOf(s, "After")))).map((s) => s.slice(0, 8).trim())
  check("B4 the security, hardening and preview steps prove it with two tenants", noTwo.length === 0 && steps(sheet).filter((s) => TWO_TENANT.includes(catOf(s))).length >= TWO_TENANT.length, noTwo)
  check("B4 POSITIVE CONTROL — an After with only a positive is caught", (() => { const a = fieldOf("Step 99 x\n- **After:** Positive: it works.\n- **Rollback:** Negative: not here.\n", "After"); return POS.test(a) && !NEG.test(a) })())
  check("B5 no owner SQL is pasted — every statement is cited by OWNER-SQL / packet section", !PASTED.test(sheet) && /OWNER-SQL §F/.test(sheet) && /§R\.6/.test(sheet) && /§M\.1/.test(sheet) && /§I\b/.test(sheet) && /Packet 1/.test(sheet) && /Packet 2/.test(sheet))
  check("B5 POSITIVE CONTROL — the paste finder sees a pasted ALTER POLICY, a REVOKE and a CREATE TRIGGER", PASTED.test("ALTER POLICY x ON public.y") && PASTED.test("REVOKE TRUNCATE ON public.x FROM anon") && PASTED.test("create trigger t before insert".toUpperCase()))

  const j = judgeSheet(sheet, typeof rules.codeShaFreshness === "function" ? rules.codeShaFreshness(ROOT) : undefined)
  check(`B6 the release-state table names the five states and says MET only where the rule accepts the row (${j.vs.filter((v: any) => v.met).length} of 5 met: ${j.vs.map((v: any) => `${v.key} ${v.met ? "MET" : "NOT MET"}`).join(" · ")})`, j.named && j.refused.length === 0, j.refused)
  const forged = judgeSheet(withRow(sheet, "SECURITY READBACK GREEN", "MET | 2026-12-07 | live_read | lane 159B | hrvaqgvukzxfskkcrwbt pg_policies storage_bucket_policy_readiness() per supabase/migrations m1348.sql"), undefined)
  check("B6 NEGATIVE — SECURITY READBACK GREEN rewritten MET from a migration file is refused even with no blocker open", forged.refused.some((r: string) => r.startsWith("SECURITY READBACK GREEN")), forged.refused)
  const cgNoSha = judgeSheet(withRow(sheet, "CODE GREEN", "MET | 2026-12-08 | ci | integrator | guards green, both halves; build green; chain log final line GUARD_EXIT=0"), typeof rules.codeShaFreshness === "function" ? rules.codeShaFreshness(ROOT) : undefined)
  check("B6 NEGATIVE — CODE GREEN written MET with no commit and no run id is refused", cgNoSha.refused.some((r: string) => r.startsWith("CODE GREEN")), cgNoSha.refused)
  check("B7 the R6 status line is on the sheet and reads APPLIED LIVE only if the rule accepts it", /^- R6 status:/m.test(sheet) && (rules.r6AppliedLive?.(sheet) === true || !/^- R6 status:\s*APPLIED LIVE/m.test(sheet)))
  const e2eLine = /^- MANUAL-E2E status:[^\n]*$/m.exec(sheet)?.[0] ?? ""
  check(`B7 the MANUAL-E2E status line is on the sheet and reads PASSED only if the rule accepts it (now: ${rules.manualE2ERecorded?.(sheet) ? "PASSED" : "not lifted"})`, e2eLine.length > 0 && (rules.manualE2ERecorded?.(sheet) === true || !/\bPASSED\b/.test(e2eLine)), e2eLine)
  check("B7 the sheet makes no release claim (releaseClaimAllowed, under the derived PUBLIC RELEASE verdict)", lib.releaseClaimAllowed(sheet, j.vs[4]?.met === true))

  // Migrations: a directory read, never a database claim.
  const files = wave159Migrations(ROOT)
  const dis = migrationDisagreements(sheet, files)
  check(`B8 every Wave 159 migration file (${files.map((f) => f.id).join(", ") || "none"} — read from the directory) has a status line naming it whose state equals the file's own first line`, files.length >= 1 && dis.length === 0, dis)
  const ctl = migrationDisagreements("- m9999 status: OWNER APPROVED AND APPLIED 2026-12-08 — `m9999-x.sql`\n- m9997 status: NOT APPLIED — `m9997-a.sql`\n- m9997 status: NOT APPLIED — `m9997-b.sql`\n",
    [{ name: "m9999-x.sql", id: "m9999", header: "-- OWNER SQL PACKET — NOT APPLIED — Wave 159" }, { name: "m9998-y.sql", id: "m9998", header: "-- OWNER SQL PACKET — NOT APPLIED — Wave 159" }, { name: "m9997-a.sql", id: "m9997", header: "-- OWNER SQL PACKET — NOT APPLIED — Wave 159" }, { name: "m9997-b.sql", id: "m9997", header: "-- OWNER SQL PACKET — NOT APPLIED — Wave 159" }])
  check(`B8 POSITIVE CONTROL — a line saying APPLIED for a NOT APPLIED file, a file with no line (a packet a later lane brings), and a shared number not said on its lines are all caught (${ctl.length} of 4)`, ctl.length === 4, ctl)
  check("B8 POSITIVE CONTROL — the wave rule keeps a 'Wave 159' file and an unlabelled file above the boundary, and lets go of a Wave 158 file",
    waveNamedBy("-- OWNER SQL PACKET — NOT APPLIED — Wave 159") === "159" && waveNamedBy("-- APPLIED LIVE 2026-12-03 via Supabase MCP (wave 158, integration)") === "158" && headerState("-- OWNER APPROVED AND APPLIED 2026-12-09 — owner — saved — Wave 159")?.state === "APPLIED" && headerState("-- OWNER SQL PACKET — NOT APPLIED — APPLIED LIVE 2026-12-09") === null)
  const migStep = steps(sheet).find((s) => catOf(s) === "this wave's migrations") ?? ""
  const blocks = migStep.split(/^(?=- m\d+ status:)/m).slice(1)
  const thinMig = blocks.filter((b) => !(/BEFORE:/.test(b) && /AFTER:/.test(b) && /ROLLBACK:/.test(b) && POS.test(b) && NEG.test(b))).map((b) => b.slice(2, 7))
  check(`B9 each migration's status line carries its own BEFORE, AFTER (positive and negative) and ROLLBACK (${blocks.length} blocks for ${files.length} files)`, blocks.length === files.length && thinMig.length === 0, thinMig)
  check("B9 the migration step says its list is a directory read, not a claim about the database", /reading the directory/.test(migStep.replace(/\s+/g, " ")) && /says nothing about the database/.test(migStep.replace(/\*\*/g, "").replace(/\s+/g, " ")))

  // The register: every OPEN item is on the sheet.
  const reg = raw(REGISTER)
  const rows = registerRows(reg)
  const badRows = rows.filter((r) => r.cells.length < 5 || !["OPEN", "RESOLVED", "ENGINEERING", "INFORMATION"].includes(r.status) || r.cells.some((c) => !c)).map((r) => r.id)
  check(`B10 the register ${REGISTER} exists and every row has its id, lane, decision, safe behaviour, ranking and one status (${rows.length} rows; ${rows.filter((r) => r.status === "OPEN").length} OPEN)`, rows.length >= 10 && badRows.length === 0 && rows.some((r) => r.status === "OPEN"), badRows)
  const notOnSheet = (doc: string) => rows.filter((r) => r.status === "OPEN" && !new RegExp(`\\b${r.id}\\b`).test(doc)).map((r) => r.id)
  check(`B10 every OPEN register item is named on the sheet (${notOnSheet(sheet).join(", ") || "all named"})`, notOnSheet(sheet).length === 0, notOnSheet(sheet))
  check("B10 POSITIVE CONTROL — a register id with a middle word (OI-SEC-1, OI-A0b-1) is read as a row, and a prose line is not", registerRows("| OI-SEC-1 | a | b | c | d | OPEN |\n| OI-A0b-1 | a | b | c | d | OPEN |\nOI-SEC-2 is prose\n").length === 2)
  const firstOpen = rows.find((r) => r.status === "OPEN")?.id ?? "OI-01"
  check(`B10 POSITIVE CONTROL — removing ${firstOpen} from the sheet is caught`, notOnSheet(sheet.replace(new RegExp(`\\b${firstOpen}\\b`, "g"), "OI-XX")).includes(firstOpen))
  const engSteps = rows.filter((r) => r.status === "ENGINEERING" && new RegExp(`^- \\*\\*Do:\\*\\*[^\\n]*\\b${r.id}\\b`, "m").test(sheet)).map((r) => r.id)
  check("B10 no ENGINEERING row is made an owner step (only real owner approvals are steps)", engSteps.length === 0, engSteps)

  // Carried forward — DERIVED from the newest superseded sheet, never typed here.
  const prevSheet = (Array.isArray(rules.SUPERSEDED_OWNER_SHEETS) ? rules.SUPERSEDED_OWNER_SHEETS : []).find((f: string) => f !== W159) ?? W158
  const old = raw(prevSheet)
  const oldCats = steps(old).map(catOf).filter(Boolean)
  const newCats = new Set(steps(sheet).map(catOf))
  const lostCats = oldCats.filter((c) => !newCats.has(c))
  check(`B11 every step category the previous sheet carried is a step here (${oldCats.length} derived from ${prevSheet.split("/").pop()})`, oldCats.length >= 10 && lostCats.length === 0, lostCats)
  const tableOf = (doc: string, heading: RegExp) => { const at = doc.search(heading); return at < 0 ? "" : doc.slice(at).split(/\n(?=## )/)[0] }
  const provRows = (doc: string) => tableOf(doc, /^## Provider and contract table/m).split("\n").filter((l) => /^\| (?!Provider|---)/.test(l))
  const oldProviders = provRows(old).map((l) => l.split("|")[1].trim())
  const lostProviders = oldProviders.filter((p) => !sheet.includes(`| ${p} |`))
  check(`B11 every provider row of the previous sheet is a provider row here (${oldProviders.length} derived)`, oldProviders.length >= 8 && lostProviders.length === 0, lostProviders)
  const oldAlso = [...old.matchAll(/^### (Also [A-Z] — [^\n]+)$/gm)].map((m) => m[1])
  const lostAlso = oldAlso.filter((a) => !sheet.includes(`### ${a}`))
  check(`B11 every 'Also' item of the previous sheet is carried (${oldAlso.length} derived)`, oldAlso.length >= 8 && lostAlso.length === 0, lostAlso)
  const capLie = provRows(sheet).filter((l) => !/\b(NOT MET|not a provider)\b/.test(l.split("|").slice(-2, -1)[0] ?? ""))
  check(`B12 every provider row's status is NOT MET (or 'not a provider'): no licence is recorded in the repository (${provRows(sheet).length} rows)`, provRows(sheet).length >= oldProviders.length && capLie.length === 0, capLie)
  const leadLines = sheet.split("\n").filter((l) => /Leadpipe/i.test(l))
  check(`B12 Leadpipe appears only as REFERENCE ONLY — NEVER INTEGRATED (${leadLines.length} lines)`, leadLines.length >= 1 && leadLines.every((l) => /REFERENCE ONLY — NEVER INTEGRATED/.test(l)))
  const unpriced = provRows(sheet).filter((l) => /\$\d/.test(l) && !/\b(published|read \d{4}-\d{2}-\d{2}|ASSUMED)\b/.test(l))
  check("B12 every price on the provider table says it is published and when it was read (never a guessed price)", unpriced.length === 0, unpriced.map((l) => l.slice(0, 80)))
}

// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
async function sectionC() {
  section("§C honesty — nothing says applied / live / connected / verified without a date or a negation; green CI never sets a live state")
  const finder = typeof rules.undatedLiveClaims === "function" ? rules.undatedLiveClaims : null
  if (!finder) { check("C1 the ONE undated-live-claim finder (release-rules undatedLiveClaims) loads", false); return }
  for (const f of [W159, REGISTER]) {
    const t = raw(f); const hits = finder(t)
    check(`C1 no sentence of ${f.split("/").pop()} says applied / live / connected / verified without a date or a negation (${hits.length} found)`, t.length > 0 && hits.length === 0, hits.slice(0, 6))
  }
  const planted = finder("m1348 is applied.\nPart of PREVIEW LIVE VERIFIED.\nVersium is connected.\nThe simulated D-ID run is connected 2026-12-07.\nThe bucket policy was verified.\nm1348 is not applied.\nm1201 applied live 2026-12-03 (read back).")
  check(`C1 POSITIVE CONTROL — the finder flags an undated 'is applied', an undated 'connected', a dated simulation 'connected' and an undated 'verified', and passes the negated and dated sentences (${planted.length} of 4)`, planted.length === 4, planted)
  const files = wave159Migrations(ROOT)
  const unclear = files.filter((f) => headerState(f.header) === null).map((f) => f.name)
  check(`C2 every Wave 159 migration file states ONE status in its first line — NOT APPLIED, or an approval / APPLIED LIVE stamp with its date — never both (${files.length} files)`, files.length >= 1 && unclear.length === 0, unclear)
  const spec = (k: string) => lib.RELEASE_STATES.find((s: any) => s.key === k)
  const row = (k: string, over: Record<string, string> = {}) => ({ state: k, status: "MET", date: "2026-12-08", origin: spec(k).specimen.origin, reader: spec(k).specimen.reader, evidence: spec(k).specimen.evidence, ...over })
  const cg = spec("CODE GREEN").specimen.evidence
  const liveWithCi = ["SECURITY READBACK GREEN", "LEGAL/LICENSING READY", "PREVIEW LIVE VERIFIED", "PUBLIC RELEASE AUTHORIZED"].filter((k) => lib.releaseStateVerdict(k, row(k, { origin: "ci", evidence: cg }), { openBlockers: [], otherStatesMet: true }).met)
  check(`C3 a green CI never sets a live state: each of the four live states written MET with origin ci and the CODE GREEN evidence is refused (DRIVEN; accepted: ${liveWithCi.join(", ") || "none"})`, liveWithCi.length === 0)
  check("C3 POSITIVE CONTROL — each live state's own specimen is accepted with no blocker open", ["SECURITY READBACK GREEN", "LEGAL/LICENSING READY", "PREVIEW LIVE VERIFIED", "PUBLIC RELEASE AUTHORIZED"].every((k) => lib.releaseStateVerdict(k, row(k), { openBlockers: [], otherStatesMet: true }).met))
  // The SECURITY READBACK row quotes the readback's OWN date and its open items (derived from the readback, not typed here).
  const rb = raw(READBACK)
  const rbDate = /^## \d+\. FRESH LIVE READBACK — (\d{4}-\d{2}-\d{2})/m.exec(rb)?.[1] ?? ""
  const openItems = [...new Set([...raw("docs/operations/WAVE159-OWNER-SQL-PACKETS.md").matchAll(/^\*\*(R-\d+) —/gm)].map((m) => m[1]))]
  const sec = lib.parseReleaseStateTable(raw(W159)).get("SECURITY READBACK GREEN")
  check(`C4 the SECURITY READBACK GREEN row carries the readback's own date (${rbDate || "none found"}) and names its open owner actions (${openItems[0] ?? "?"} … ${openItems[openItems.length - 1] ?? "?"}), and reads NOT MET while the readback says NOT MET`,
    !!rbDate && !!sec && sec.date === rbDate && sec.evidence.includes(rbDate) && openItems.length >= 1 && sec.evidence.includes(openItems[0]) && sec.evidence.includes(openItems[openItems.length - 1])
    && (!/\*\*SECURITY READBACK GREEN[^|]*\|\s*\*\*NOT MET\*\*/.test(rb) || sec.status === "NOT MET"), sec)
}

// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
const SKELETONS = ["WAVE159-FINAL-REPORT.md", "WAVE159-SOURCE-MAP.md", "WAVE159-SECURITY-REACH-RECONCILIATION.md", "WAVE159-UX-VISUAL-ACCEPTANCE.md", "WAVE159-EXCEPTION-LEDGER.md", "WAVE159-ROLE-MATRIX.md", "WAVE159-PROVIDER-MATRIX.md"]
async function sectionD() {
  section("§D the owner documents exist with real headings; a section not yet written says PENDING, never done")
  const sectionsOf = (t: string) => t.split(/^## /m).slice(1)
  const bad: string[] = []
  for (const f of SKELETONS) {
    const t = raw(`docs/operations/${f}`)
    const secs = sectionsOf(t)
    if (!t) { bad.push(`${f}: absent`); continue }
    if (secs.length < 3) bad.push(`${f}: ${secs.length} headings`)
    const empty = secs.filter((s) => s.split("\n").slice(1).join("\n").trim().length === 0).map((s) => s.split("\n")[0])
    if (empty.length) bad.push(`${f}: empty sections ${empty.join(", ")}`)
    const hits = rules.undatedLiveClaims?.(t) ?? []
    if (hits.length) bad.push(`${f}: ${hits[0]}`)
    if (/\b(?:CODE GREEN|SECURITY READBACK GREEN|LEGAL\/LICENSING READY|PREVIEW LIVE VERIFIED|PUBLIC RELEASE AUTHORIZED)\s*(?:\||:|—|-)?\s*MET\b/.test(t)) bad.push(`${f}: names a release state MET`)
  }
  check(`D1 the ${SKELETONS.length} Wave 159 owner documents exist, each with at least three headings, no empty section, no undated live claim and no release state written MET`, bad.length === 0, bad)
  const pendingNone = SKELETONS.filter((f) => !/PENDING — PASS 2/.test(raw(`docs/operations/${f}`)))
  check(`D1 each still carries its PENDING — PASS 2 marker until PASS 2 fills it (${pendingNone.join(", ") || "all marked"}) — a skeleton never reads as finished`, pendingNone.length === 0 || pendingNone.every((f) => !/\bPENDING\b/.test(raw(`docs/operations/${f}`)) && sectionsOf(raw(`docs/operations/${f}`)).length >= 3), pendingNone)
  check("D2 lane 159O did not write the documents owned by other lanes (the acceptance gate ledger is 159N's)", !/lane 159O/.test(raw("docs/operations/WAVE159-ACCEPTANCE-GATE-LEDGER.md")))
}

async function main() {
  console.log(`wave159-o-guard — ROOT=${ROOT}`)
  const before = gitStatus()
  lib = await load("lib/platform/go-live-readiness.ts")
  rules = await load("scripts/release-rules.ts")
  if (typeof lib.releaseStateVerdict !== "function" || typeof lib.parseReleaseStateTable !== "function") check("the release-state rule loads", false)
  else for (const [name, fn] of [["§A", sectionA], ["§B", sectionB], ["§C", sectionC], ["§D", sectionD]] as Array<[string, () => Promise<void>]>) {
    try { await fn() } catch (e) { check(`${name} ran to completion`, false, (e as Error)?.stack?.split("\n").slice(0, 4).join(" | ")) }
  }
  check("E1 the guard wrote nothing into the repository (git status is the same before and after)", gitStatus() === before)
  const sheet = raw(W159)
  const tally = (re: RegExp) => (sheet.match(re) ?? []).length
  console.log(`\nSHEET ${W159}: ${steps(sheet).length} steps · release states NOT MET ${tally(/^\| (?:CODE GREEN|SECURITY READBACK GREEN|LEGAL\/LICENSING READY|PREVIEW LIVE VERIFIED|PUBLIC RELEASE AUTHORIZED) \| NOT MET \|/gm)} / MET ${tally(/^\| (?:CODE GREEN|SECURITY READBACK GREEN|LEGAL\/LICENSING READY|PREVIEW LIVE VERIFIED|PUBLIC RELEASE AUTHORIZED) \| MET \|/gm)} · migration status lines ${tally(/^- m\d+ status:/gm)} · register OPEN ${registerRows(raw(REGISTER)).filter((r) => r.status === "OPEN").length}`)
  console.log(`\n${passed} passed, ${failed} failed`)
  console.log(failed ? "WAVE159_O_FAIL" : "WAVE159_O_PASS")
  console.log("BLIND SPOTS:")
  console.log("  · The current sheet is the highest-numbered one in THIS tree. A sheet created early for a later wave becomes current at once (by design: the rule is 'the newest wave's sheet'); its CODE GREEN row then reads NOT MET until certified.")
  console.log("  · §A drives the real freshness reader on throwaway repositories; the real sheet's CODE GREEN is judged against this checkout. A SHALLOW clone without the certified commit refuses (by design).")
  console.log("  · The four live states are judged with no blocker open (a MET must survive the rule even then); which obligations are open is test:release-blockers §H's derivation.")
  console.log("  · The undated-live-claim finder judges words: a claim split across two sentences, or a negation that does not govern the claim, is not seen. Scope: the Wave 159 sheet, the register and the PASS 1 documents.")
  console.log("  · Migration status lines are compared with each FILE's first line — a directory read. Whether a packet was run on the live project needs a live read; nothing here reads the database.")
  console.log("  · The register is the integrator's list; whether a lane report holds an owner item the register lacks is PASS 2's reconciliation, not this guard's.")
  if (failed) { console.log(`FAILED:\n  - ${fails.join("\n  - ")}`); process.exit(1) }
}
main().catch((e) => { console.error(e); process.exit(1) })
