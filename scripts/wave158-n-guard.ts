#!/usr/bin/env tsx
/**
 * scripts/wave158-n-guard.ts — wave 158, lane 158N. THE RELEASE GATE READS THE NEWEST OWNER SHEET, AND NOTHING SAYS LIVE
 * WITHOUT A DATED READ-BACK. Acceptance case T60: "all CI, migrations and live states independently certified on exact head
 * and deferred owners named".
 *
 * §A  T60 — the CODE GREEN row that counts is docs/operations/WAVE158-OWNER-ACTION-SHEET.md's (scripts/release-rules.ts
 *     OWNER_ACTION_SHEET), and the exemption list (CODE_GREEN_EXEMPT) admits it. DRIVEN on a throwaway git repository in
 *     os.tmpdir() with the REAL sheet text and the REAL freshness reader (codeShaFreshness):
 *       POSITIVE  a sheet-only commit writing the row MET for the commit it certifies → the sheet passes the rule and CODE GREEN
 *                 reads MET (no code change needed — the integrator's later commit is exactly this one);
 *       NEGATIVE  the same row naming an OLDER commit → refused; a non-exempt file (the final report, release-rules.ts) changed
 *                 after the certified commit → refused; a DEPTH-1 clone of the sheet-only commit → refused (unknown).
 *     Red at base: the base rules exempt the Wave 157 sheet, not the Wave 158 one, so the positive is refused there.
 * §B  The current sheet (rules, never waypoints): the five states, each MET only where the one rule accepts it; every step's
 *     fields in the required order with a positive AND a negative After (two tenants for the security and preview steps); no
 *     owner SQL pasted; the R6 / MANUAL-E2E / migration status lines; every m12NN / m13NN migration file has a status line that
 *     agrees with the file's own first line; the ten directive items; everything the superseded Wave 157 sheet still carried
 *     (categories, provider rows, "Also" items, derived from that file) and the Wave 158 owner items are on it.
 * §C  Honesty: no sentence in the sheet, the Wave 158 migration headers or the go-live board note says applied / live /
 *     connected / verified without a date or a negation; "simulated" never sits beside "connected"; a simulated credential
 *     never reads Connected (lib/connections/connection-truth.ts, DRIVEN); a green CI never sets PUBLIC RELEASE AUTHORIZED
 *     (releaseStateVerdict, DRIVEN). A positive control beside each.
 * §D  The superseded sheets: the Wave 157 and Wave 156 CODE GREEN rows read NOT MET and say superseded (supersededRowHonest),
 *     and any commit they name is not the tree being judged.
 *
 * RED AT BASE: W158N_ROOT=<pre-wave tree> runs the same checks against the starting commit.
 * Honesty: nothing here reads GitHub, the live database or a provider. Every MET in a fixture is a fixture; the real sheet's
 * five rows read NOT MET today and the checks hold whether they read NOT MET or (once the rule accepts them) MET.
 */
import { existsSync, readFileSync, readdirSync, mkdtempSync, writeFileSync, mkdirSync, rmSync } from "node:fs"
import { join, dirname } from "node:path"
import { tmpdir } from "node:os"
import { spawnSync } from "node:child_process"
import { pathToFileURL } from "node:url"

const ROOT = process.env.W158N_ROOT || process.cwd()
let passed = 0, failed = 0
const fails: string[] = []
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; console.log(`  ✓ ${name}`) } else { failed++; fails.push(name); console.log(`  ✗ ${name}${detail !== undefined ? `\n      ${JSON.stringify(detail)?.slice(0, 600)}` : ""}`) }
}
const section = (s: string) => console.log(`\n═══ ${s} ═══`)
const raw = (f: string, root = ROOT) => { const p = join(root, f); return existsSync(p) ? readFileSync(p, "utf8") : "" }
const load = async (p: string): Promise<any> => { if (!existsSync(join(ROOT, p))) return {}; return import(pathToFileURL(join(ROOT, p)).href).catch(() => ({})) }

const W158 = "docs/operations/WAVE158-OWNER-ACTION-SHEET.md"
const W157 = "docs/operations/WAVE157-OWNER-ACTION-SHEET.md"
const W156 = "docs/operations/WAVE156-OWNER-ACTION-SHEET.md"
const FIVE = ["CODE GREEN", "SECURITY READBACK GREEN", "LEGAL/LICENSING READY", "PREVIEW LIVE VERIFIED", "PUBLIC RELEASE AUTHORIZED"]
let lib: any = {}, rules: any = {}

/**
 * THE SHEET JUDGE — one function for the real sheet and every fixture, so a fixture that passes proves the real sheet passes
 * in that state. CODE GREEN is judged in full (its freshness reader is git). The four live states are judged by the rule with
 * no blocker open: a row may say MET only if the rule would accept it even then. Their blocker accounting (O1, O2, O3, O4,
 * SEK …) is test:release-blockers §H's — this judge never reads a blocker as discharged, and never invents one.
 */
function judgeSheet(md: string, fresh: ((sha: string) => string) | undefined) {
  const t: Map<string, any> = lib.parseReleaseStateTable(md)
  const firstFour = FIVE.slice(0, 4).map((k) => lib.releaseStateVerdict(k, t.get(k), { openBlockers: [], codeShaFresh: fresh }))
  const pub = lib.releaseStateVerdict("PUBLIC RELEASE AUTHORIZED", t.get("PUBLIC RELEASE AUTHORIZED"), { openBlockers: [], otherStatesMet: firstFour.every((v: any) => v.met), codeShaFresh: fresh })
  const vs = [...firstFour, pub]
  const refused = vs.filter((v: any) => !v.met && t.get(v.key)?.status === "MET").map((v: any) => `${v.key}: ${v.why}`)
  return { named: FIVE.every((k) => t.has(k)), vs, refused, codeGreen: vs[0] }
}
const ROW_OF = (md: string, state: string) => new RegExp(`^\\| ${state.replace("/", "\\/")} \\|[^\\n]*$`, "m")
const withRow = (md: string, state: string, cells: string) => md.replace(ROW_OF(md, state), `| ${state} | ${cells} |`)
const codeGreenMet = (sha: string) => `MET | 2026-12-04 | ci | integrator | head ${sha}: guards run 46700000001 green, both halves; build run 46700000002 green; chain log final line GUARD_EXIT=0`

function tempRepo() {
  const dir = mkdtempSync(join(tmpdir(), "w158n-"))
  const git = (cwd: string, ...a: string[]) => { const r = spawnSync("git", a, { cwd, encoding: "utf8" }); if (r.status !== 0) throw new Error(`git ${a.join(" ")}: ${r.stderr}`); return r.stdout.trim() }
  git(dir, "init", "-q"); git(dir, "config", "user.email", "w158n@example.test"); git(dir, "config", "user.name", "w158n"); git(dir, "config", "commit.gpgsign", "false")
  const commit = (files: Record<string, string>, msg: string) => {
    for (const [f, c] of Object.entries(files)) { mkdirSync(dirname(join(dir, f)), { recursive: true }); writeFileSync(join(dir, f), c) }
    git(dir, "add", "-A"); git(dir, "commit", "-q", "-m", msg); return git(dir, "rev-parse", "HEAD")
  }
  return { dir, git, commit }
}

// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
async function sectionA() {
  section("§A T60 — the newest sheet's CODE GREEN row counts; a sheet-only commit certifies, an old SHA / a code change / a shallow clone refuses")
  check(`T60 the release rules read the Wave 158 sheet (OWNER_ACTION_SHEET = ${rules.OWNER_ACTION_SHEET ?? "absent"}) and it exists`, rules.OWNER_ACTION_SHEET === W158 && raw(W158).length > 0)
  const exempt: string[] = Array.isArray(rules.CODE_GREEN_EXEMPT) ? rules.CODE_GREEN_EXEMPT : []
  check(`T60 CODE_GREEN_EXEMPT is exported and admits exactly the ledger, the current sheet and the superseded sheets (${exempt.join(", ") || "not exported"})`,
    exempt.includes(W158) && exempt.includes("docs/operations/ACTIVATION-CHECKLIST.md") && exempt.includes(W157) && exempt.includes(W156)
    && exempt.every((f) => f === "docs/operations/ACTIVATION-CHECKLIST.md" || /^docs\/operations\/WAVE\d+-OWNER-ACTION-SHEET\.md$/.test(f)))
  if (typeof rules.codeShaFreshness !== "function" || typeof lib.releaseStateVerdict !== "function") { check("T60 the freshness reader and the release-state rule load", false); return }

  const sheet = raw(W158) || "<!-- release-states:start -->\n| CODE GREEN | NOT MET | — | — | — | absent |\n<!-- release-states:end -->\n"
  const repo = tempRepo()
  const shallow = join(repo.dir, "..", `${repo.dir.split("/").pop()}-shallow`)
  try {
    const A0 = repo.commit({ "lib/a.ts": "export const a = 1\n", [W158]: sheet, [W157]: raw(W157), "docs/operations/ACTIVATION-CHECKLIST.md": "ledger\n" }, "A0: older code")
    const A = repo.commit({ "lib/a.ts": "export const a = 2\n" }, "A: the commit the integrator certifies")
    // The integrator's later commit: ONLY the sheet row (and the superseded record + the ledger, both exempt).
    const sheetMet = withRow(sheet, "CODE GREEN", codeGreenMet(A))
    repo.commit({ [W158]: sheetMet, [W157]: `${raw(W157)}\n`, "docs/operations/ACTIVATION-CHECKLIST.md": "ledger, row noted\n" }, "B: write CODE GREEN MET (sheet-only)")
    const fresh = rules.codeShaFreshness(repo.dir)
    const pos = judgeSheet(sheetMet, fresh)
    check(`T60 POSITIVE — the REAL sheet with only its CODE GREEN row rewritten MET for the certified commit, in a sheet-only commit: CODE GREEN reads MET and the sheet passes the rule (${pos.codeGreen?.why})`,
      pos.codeGreen?.met === true && pos.refused.length === 0 && pos.named, pos.refused)
    check("T60 POSITIVE — the other four states stay NOT MET with CODE GREEN met (code green never implies a live state)", pos.vs.slice(1).every((v: any) => v.met === false), pos.vs.map((v: any) => `${v.key}:${v.met}`))
    const older = judgeSheet(withRow(sheet, "CODE GREEN", codeGreenMet(A0)), fresh)
    check("T60 NEGATIVE — the same row naming an OLDER commit is refused (an old SHA's green is not the latest green)", older.codeGreen?.met === false && older.refused.length === 1 && /OLDER/.test(older.codeGreen?.why ?? ""), older.refused)

    const g = spawnSync("git", ["clone", "-q", "--depth", "1", `file://${repo.dir}`, shallow], { encoding: "utf8" })
    const shallowFresh = g.status === 0 ? rules.codeShaFreshness(shallow) : null
    const sh = shallowFresh ? judgeSheet(sheetMet, shallowFresh) : null
    check(`T60 NEGATIVE — a DEPTH-1 checkout of the sheet-only commit does not hold the certified commit: it reads ${shallowFresh?.(A) ?? "n/a"} and CODE GREEN is refused, not passed`,
      !!sh && shallowFresh!(A) === "unknown" && sh.codeGreen?.met === false && sh.refused.length === 1, g.stderr || sh?.refused)

    repo.commit({ [W156]: "| CODE GREEN | NOT MET | superseded |\n" }, "C: another exempt sheet only")
    check("T60 CONTROL — a later commit touching only another exempt sheet keeps the certification fresh", rules.codeShaFreshness(repo.dir)(A) === "fresh")
    repo.commit({ "docs/operations/WAVE158-FINAL-REPORT.md": "# report\n" }, "D: the final report, after certification")
    const afterReport = judgeSheet(sheetMet, rules.codeShaFreshness(repo.dir))
    check("T60 NEGATIVE — a non-exempt file (the final report) committed after the certified commit makes the row stale: refused", afterReport.codeGreen?.met === false && /OLDER/.test(afterReport.codeGreen?.why ?? ""), afterReport.codeGreen)
    const r2 = tempRepo()
    try {
      r2.commit({ "lib/a.ts": "1\n", [W158]: sheet }, "A")
      const cert = r2.git(r2.dir, "rev-parse", "HEAD")
      r2.commit({ [W158]: withRow(sheet, "CODE GREEN", codeGreenMet(cert)), "scripts/release-rules.ts": "export const changed = true\n" }, "B: sheet AND a rule file")
      check("T60 NEGATIVE — writing the row in the same commit as a rule change is refused (the rule file is not exempt)", rules.codeShaFreshness(r2.dir)(cert) === "stale")
    } finally { rmSync(r2.dir, { recursive: true, force: true }) }
  } catch (e) {
    check("T60 the throwaway-repository proof ran", false, (e as Error).message)
  } finally { rmSync(repo.dir, { recursive: true, force: true }); rmSync(shallow, { recursive: true, force: true }) }

  // The real tree: the sheet's row is judged against THIS checkout.
  const real = judgeSheet(raw(W158), rules.codeShaFreshness(ROOT))
  check(`T60 the real sheet's CODE GREEN row reads MET only if the rule accepts it against this tree (now: ${real.codeGreen?.met ? "MET" : `NOT MET — ${real.codeGreen?.why}`}; derived)`, real.named && real.refused.length === 0, real.refused)
}

// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
const steps = (doc: string) => doc.split(/^## /m).filter((s) => /^Step \d+ /.test(s))
const FIELDS = ["Category", "Live today[^*]*", "Who", "Before", "Do", "After", "Rollback", "Risk and cost", "Unblocks"]
const fieldOf = (step: string, f: string) => { const m = new RegExp(`^- \\*\\*${f}:\\*\\*([\\s\\S]*?)(?=^- \\*\\*|^- [A-Za-z0-9-]+ status:|^## |(?![\\s\\S]))`, "m").exec(step); return (m?.[1] ?? "").replace(/\s+/g, " ") }
const PASTED = /\b(ALTER POLICY|CREATE POLICY|DROP POLICY|CREATE OR REPLACE FUNCTION|DROP INDEX|INSERT INTO|UPDATE public\.|DELETE FROM|ALTER TABLE|DROP TABLE)\b/
const MIG_FILE = /^m1[23]\d{2}-.*\.sql$/
/** Wave 159 (lane 159B): the m12NN / m13NN range alone was a WAYPOINT — it held only Wave 158's files until the next wave took
 *  the next free number (m1347, m1348: `-- OWNER SQL PACKET — NOT APPLIED — Wave 159`, judged by scripts/wave159-b-guard.ts).
 *  RULE: a file in the range is Wave 158's unless its own first line names ANOTHER wave. A first line naming no wave stays
 *  Wave 158's, so a new unlabelled file cannot slip out of B8/C2 by saying nothing. */
const waveNamedBy = (header: string) => /\bwave (\d+)\b/i.exec(header)?.[1]
const isWave158Migration = (name: string, header: string) => MIG_FILE.test(name) && (waveNamedBy(header) ?? "158") === "158"
const firstLineOfMigration = (f: string) => raw(`supabase/migrations/${f}`).split("\n")[0]
const HEADER_STATE = /^-- (WRITTEN, NOT APPLIED|APPLIED LIVE (\d{4}-\d{2}-\d{2}))/
const statusLineOf = (md: string, id: string) => new RegExp(`^- ${id} status:\\s*(WRITTEN, NOT APPLIED|APPLIED LIVE (\\d{4}-\\d{2}-\\d{2}))[^\\n]*$`, "m").exec(md)
/** RULE — every Wave 158 migration FILE has a status line on the sheet whose state equals the file's own first line. */
function migrationDisagreements(md: string, files: Array<{ name: string; header: string }>): string[] {
  const out: string[] = []
  for (const f of files) {
    const id = f.name.split("-")[0]
    const h = HEADER_STATE.exec(f.header), s = statusLineOf(md, id)
    if (!h) out.push(`${id}: the file's first line states no recognised status`)
    else if (!s) out.push(`${id}: no '- ${id} status:' line on the sheet`)
    else if (s[1].startsWith("WRITTEN") !== h[1].startsWith("WRITTEN") || (s[2] ?? "") !== (h[2] ?? "")) out.push(`${id}: sheet says '${s[1]}', file says '${h[1]}'`)
  }
  return out
}

async function sectionB() {
  section("§B the current sheet — rules, never waypoints")
  const sheet = raw(W158)
  check("B1 the Wave 158 owner sheet exists", sheet.length > 0)
  if (!sheet) return
  const quote = /^Required order[^"]*"([^"]+)"/m.exec(sheet)?.[1] ?? ""
  const phrases = quote.replace(/\.$/, "").split(";").map((s) => s.replace(/\s+/g, " ").trim()).filter(Boolean)
  const thin = (doc: string) => steps(doc).flatMap((s) => FIELDS.filter((f) => !new RegExp(`^- \\*\\*${f}:\\*\\*`, "m").test(s)).map((f) => `${s.slice(0, 8).trim()} lacks ${f}`))
  check(`B2 every step (${steps(sheet).length}) names category, live today, who, before, do, after, rollback, risk and cost, and what it unblocks`, steps(sheet).length >= 12 && thin(sheet).length === 0, thin(sheet))
  const catOf = (s: string) => (/^- \*\*Category:\*\*\s*(.+)$/m.exec(s)?.[1] ?? "").trim()
  const orderOf = (doc: string) => steps(doc).map((s) => phrases.indexOf(catOf(s)))
  const inOrder = (idx: number[]) => idx.every((n, i) => n >= 0 && (i === 0 || n >= idx[i - 1])) && phrases.every((_, p) => idx.includes(p))
  check(`B3 the steps follow the required order and cover every phrase (${phrases.length} phrases; indices ${orderOf(sheet).join(",")})`, phrases.length >= 12 && inOrder(orderOf(sheet)))
  const parts = sheet.split(/^(?=## Step )/m)
  check("B3 POSITIVE CONTROL — swapping step 1 and step 3 breaks the order; deleting a step's Risk and cost is caught",
    !inOrder(orderOf([parts[0], parts[3], parts[2], parts[1], ...parts.slice(4)].join(""))) && thin(sheet.replace(/^- \*\*Risk and cost:\*\*/m, "- Risk and cost:")).length > 0)
  const POS = /\bPositive\b[^:\n]{0,40}:/, NEG = /\bNegative\b[^:\n]{0,40}:/
  const noPosNeg = steps(sheet).filter((s) => { const a = fieldOf(s, "After"); return !POS.test(a) || !NEG.test(a) }).map((s) => s.slice(0, 8).trim())
  check("B4 every step's After names the read-back that proves it, positive AND negative", noPosNeg.length === 0, noPosNeg)
  const TWO_TENANT = ["critical Storage/Media policies", "§R.6 if not applied", "seed accounts", "first preview and actual smoked customer journeys"]
  const noTwo = steps(sheet).filter((s) => TWO_TENANT.includes(catOf(s)) && !(/\btenant A\b/.test(fieldOf(s, "After")) && /\btenant B\b/.test(fieldOf(s, "After")))).map((s) => s.slice(0, 8).trim())
  check("B4 the security and preview steps prove it with two tenants (tenant A refused tenant B's rows)", noTwo.length === 0, noTwo)
  check("B4 POSITIVE CONTROL — an After with only a positive is caught", (() => { const s = "Step 99 x\n- **After:** Positive: it works.\n- **Rollback:** Negative: not here.\n"; const a = fieldOf(s, "After"); return POS.test(a) && !NEG.test(a) })())
  check("B5 no owner SQL is pasted — every statement is cited by OWNER-SQL / packet section", !PASTED.test(sheet) && /OWNER-SQL §F/.test(sheet) && /§R\.6/.test(sheet) && /§M\.1/.test(sheet) && /§I\b/.test(sheet))
  check("B5 POSITIVE CONTROL — the paste finder sees a pasted ALTER POLICY and DROP TABLE", PASTED.test("ALTER POLICY x ON public.y") && PASTED.test("DROP TABLE public.seller_intakes;"))

  // The five states and the status lines.
  const j = judgeSheet(sheet, typeof rules.codeShaFreshness === "function" ? rules.codeShaFreshness(ROOT) : undefined)
  check(`B6 the release-state table names the five states and says MET only where the rule accepts the row (${j.vs.filter((v: any) => v.met).length} of 5 met: ${j.vs.map((v: any) => `${v.key} ${v.met ? "MET" : "NOT MET"}`).join(" · ")})`, j.named && j.refused.length === 0, j.refused)
  const forged = judgeSheet(withRow(sheet, "SECURITY READBACK GREEN", "MET | 2026-12-03 | live_read | Wave 158 integrator | hrvaqgvukzxfskkcrwbt pg_policies storage_bucket_policy_readiness() per supabase/migrations m855.sql"), undefined)
  check("B6 NEGATIVE — SECURITY READBACK GREEN rewritten MET from a migration file is refused even with no blocker open", forged.refused.some((r: string) => r.startsWith("SECURITY READBACK GREEN")), forged.refused)
  check("B7 the R6 status line is on the sheet and reads APPLIED LIVE only if the rule accepts it", /^- R6 status:/m.test(sheet) && (rules.r6AppliedLive?.(sheet) === true || !/^- R6 status:\s*APPLIED LIVE/m.test(sheet)))
  const e2eLine = /^- MANUAL-E2E status:[^\n]*$/m.exec(sheet)?.[0] ?? ""
  check(`B7 the MANUAL-E2E status line is on the sheet and reads PASSED only if the rule accepts it (now: ${rules.manualE2ERecorded?.(sheet) ? "PASSED" : "not lifted"})`, e2eLine.length > 0 && (rules.manualE2ERecorded?.(sheet) === true || !/\bPASSED\b/.test(e2eLine)), e2eLine)
  check("B7 the sheet makes no release claim (releaseClaimAllowed, under the derived PUBLIC RELEASE verdict)", lib.releaseClaimAllowed(sheet, j.vs[4]?.met === true))

  // Migrations: a directory read, never a database claim.
  let migFiles: Array<{ name: string; header: string }> = []
  let otherWave: string[] = []
  try {
    const inRange = readdirSync(join(ROOT, "supabase/migrations")).filter((f) => MIG_FILE.test(f)).sort().map((f) => ({ name: f, header: firstLineOfMigration(f) }))
    migFiles = inRange.filter((f) => isWave158Migration(f.name, f.header))
    otherWave = inRange.filter((f) => !isWave158Migration(f.name, f.header)).map((f) => `${f.name.split("-")[0]} (wave ${waveNamedBy(f.header)})`)
  } catch { /* none */ }
  const dis = migrationDisagreements(sheet, migFiles)
  check(`B8 every Wave 158 migration file (m12NN / m13NN: ${migFiles.map((f) => f.name.split("-")[0]).join(", ") || "none"}; another wave's by its own first line: ${otherWave.join(", ") || "none"}) has a status line on the sheet that agrees with the file's own first line`, migFiles.length >= 1 && dis.length === 0, dis)
  const ctl = migrationDisagreements("- m9999 status: APPLIED LIVE 2026-12-03 — x\n", [{ name: "m9999-x.sql", header: "-- WRITTEN, NOT APPLIED (lane)" }, { name: "m9998-y.sql", header: "-- WRITTEN, NOT APPLIED" }])
  check("B8 POSITIVE CONTROL — a sheet that says APPLIED LIVE for a file whose first line says WRITTEN, and a file with no status line, are both caught", ctl.length === 2, ctl)
  check("B8 POSITIVE CONTROL — the wave rule keeps a 'wave 158' file and a file naming no wave, and lets go only of a file whose first line names another wave",
    isWave158Migration("m1201-x.sql", "-- APPLIED LIVE 2026-12-03 via Supabase MCP (wave 158, lane 158A)") &&
    isWave158Migration("m1349-x.sql", "-- WRITTEN, NOT APPLIED") &&
    !isWave158Migration("m1347-x.sql", "-- OWNER SQL PACKET — NOT APPLIED — Wave 159") &&
    !isWave158Migration("m1100-x.sql", "-- WRITTEN, NOT APPLIED (wave 158)"))
  const migStep = steps(sheet).find((s) => catOf(s) === "this wave's migrations") ?? ""
  const blocks = migStep.split(/^(?=- m1[23]\d{2} status:)/m).slice(1)
  const thinMig = blocks.filter((b) => !(/BEFORE:/.test(b) && /AFTER:/.test(b) && /ROLLBACK:/.test(b) && POS.test(b) && NEG.test(b))).map((b) => b.slice(2, 7))
  check(`B8 each migration's status line carries its own BEFORE, AFTER (positive and negative) and ROLLBACK (${blocks.length} blocks)`, blocks.length === migFiles.length && thinMig.length === 0, thinMig)
  check("B8 the migration step says its list is a directory read, not a claim about the database", /reading the directory/.test(migStep) && /says nothing about the database/.test(migStep))

  // The ten directive items.
  const dRows = [...sheet.matchAll(/^\| (D\d+) \|([^\n]*)$/gm)].map((m) => ({ id: m[1], cells: m[2].split("|").map((c) => c.trim()) }))
  const missingD = Array.from({ length: 10 }, (_, i) => `D${i + 1}`).filter((d) => { const r = dRows.find((x) => x.id === d); return !r || !r.cells[1] || !r.cells[2] || !r.cells[3] })
  check(`B9 each of directive 158N's ten items has a row with its step, its state read from the repository and how it was read (${dRows.length} rows)`, missingD.length === 0, missingD)

  // Carried forward — DERIVED from the superseded Wave 157 sheet, never typed here.
  const old = raw(W157)
  const oldCats = steps(old).map(catOf).filter(Boolean)
  const newCats = new Set(steps(sheet).map(catOf))
  const lostCats = oldCats.filter((c) => !newCats.has(c))
  check(`B10 every step category the Wave 157 sheet carried is a step here (${oldCats.length} derived from ${W157})`, oldCats.length >= 10 && lostCats.length === 0, lostCats)
  const tableOf = (doc: string, heading: RegExp) => { const at = doc.search(heading); return at < 0 ? "" : doc.slice(at).split(/\n(?=## )/)[0] }
  const oldProviders = tableOf(old, /^## Provider and contract table/m).split("\n").filter((l) => /^\| (?!Provider|---)/.test(l)).map((l) => l.split("|")[1].trim())
  const lostProviders = oldProviders.filter((p) => !sheet.includes(`| ${p} |`))
  check(`B10 every provider row of the Wave 157 table is a provider row here (${oldProviders.length} derived)`, oldProviders.length >= 8 && lostProviders.length === 0, lostProviders)
  const oldAlso = [...old.matchAll(/^### (Also [A-Z] — [^\n]+)$/gm)].map((m) => m[1])
  const lostAlso = oldAlso.filter((a) => !sheet.includes(`### ${a}`))
  check(`B10 every 'Also' item of the Wave 157 sheet is carried (${oldAlso.length} derived)`, oldAlso.length >= 8 && lostAlso.length === 0, lostAlso)
  const W158_ITEMS = ["§32", "§6.25", "Reseller Addendum", "FIELD_PILOT_DESIGN.dollarCapUsd", "IVC_OWNER_DECISION", "voice deletion", "English", "voice-consent-2026-11-30.pending", "draft_requires_approval", "Social-source authorizations", "broker_owner", "before the agent leaves", "example only", "Comparable sale prices", "Xara", "box kit", "Remotion", "Meta", "E-sign initials", "IDX", "§8 Q", "m1180", "m1190", "four tenant shapes", "provider call budget is zero", "certified head"]
  const missingItems = W158_ITEMS.filter((w) => !sheet.includes(w))
  check(`B11 every Wave 158 owner item (Batch 1 holds, PROVIDER-EVIDENCE §8 questions, caps, consent wording, Xara, box kit, the manual E2E against the certified head) is on the sheet (${W158_ITEMS.length} items)`, missingItems.length === 0, missingItems)
  const lanes = ["158D", "158H", "158I", "158J", "158K", "158L", "158M"].filter((l) => !new RegExp(`^\\| ${l} \\|`, "m").test(sheet))
  check("B11 the lanes still running have a row naming what they will hold for the owner", lanes.length === 0, lanes)
  const capRows = tableOf(sheet, /^## Provider and contract table/m).split("\n").filter((l) => /^\| (?!Provider|---)/.test(l))
  const capLie = capRows.filter((l) => !/\b(NOT MET|not a provider)\b/.test(l.split("|").slice(-2, -1)[0] ?? ""))
  check(`B12 every provider row's status is NOT MET (or 'not a provider'): no license is recorded in the repository (${capRows.length} rows)`, capRows.length >= 15 && capLie.length === 0, capLie)
  const leadLines = sheet.split("\n").filter((l) => /Leadpipe/i.test(l))
  check(`B12 Leadpipe appears only as REFERENCE ONLY — NEVER INTEGRATED (${leadLines.length} lines)`, leadLines.length >= 1 && leadLines.every((l) => /REFERENCE ONLY — NEVER INTEGRATED/.test(l)))
}

// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
/**
 * THE UNDATED-LIVE-CLAIM FINDER (published). A sentence claims a live state when it says applied live / is applied / are
 * applied / connected / is live / went live / verified. It is honest when it carries an ISO date or a negation (not, never,
 * no, only, until, unless, without, held, pending, refused, NOT MET, cannot, whether, after, once, when, if, a <date>
 * placeholder); a question (a first table cell ending in '?') is not a claim, and a release-state NAME is not a claim. A sentence that pairs a simulated /
 * in-memory / stubbed / mocked / fixture / canary result with "connected" or "live" is flagged even when dated — a
 * simulation never renders as connected. Wrapped markdown lines are joined before splitting.
 * BLIND SPOTS: a claim spread over two sentences; a negation that does not govern the claim ("not only … but connected").
 */
const CLAIM = /\b(applied live|is applied|are applied|was applied|were applied|now applied|connected|is live|are live|went live|verified)\b/i
const NEGATION = /\b(not|never|no|only|until|unless|without|held|pending|refus\w*|REFUSED|cannot|can't|whether|nothing|nobody|none|after|once|when|if)\b|<date>|<YYYY-MM-DD>/i
/** The five release-state NAMES contain "VERIFIED" / "GREEN"; a name is not a claim. */
const STATE_NAMES = /\b(CODE GREEN|SECURITY READBACK GREEN|LEGAL\/LICENSING READY|PREVIEW LIVE VERIFIED|PUBLIC RELEASE AUTHORIZED)\b/g
const SIMULATION = /\b(simulat\w*|in-memory|stub\w*|mock\w*|fixtures?|canar(?:y|ies))\b/i
function undatedLiveClaims(text: string): string[] {
  const joined = text.replace(/\n {2,}(?=\S)/g, " ")
  const out: string[] = []
  for (const sentence of joined.split(/(?<=[.!?;])\s+|\n/)) {
    const s = sentence.replace(STATE_NAMES, "")
    if (!CLAIM.test(s) || /\?\s*(\|.*)?$/.test(s.split("|").slice(0, 2).join("|").trim())) continue
    if (SIMULATION.test(s) && /\b(connected|is live|are live|went live)\b/i.test(s) && !/\bnever\b/i.test(s)) { out.push(`simulation as connected: ${s.trim().slice(0, 140)}`); continue }
    if (!/\b\d{4}-\d{2}-\d{2}\b/.test(s) && !NEGATION.test(s)) out.push(s.trim().slice(0, 140))
  }
  return out
}

async function sectionC() {
  section("§C honesty — nothing says applied / live / connected / verified without a dated read-back; a simulation never reads connected; green CI never authorizes")
  const sheet = raw(W158)
  const hits = undatedLiveClaims(sheet)
  check(`C1 no sentence of the Wave 158 sheet says applied / live / connected / verified without a date or a negation, and none pairs a simulation with connected (${hits.length} found)`, sheet.length > 0 && hits.length === 0, hits.slice(0, 6))
  const planted = undatedLiveClaims("m1201 is applied.\nPart of PREVIEW LIVE VERIFIED.\nD-ID is connected.\nThe simulated D-ID run is connected 2026-12-03.\nThe bucket policy was verified.\nm1201 is not applied.\nm1115 applied live 2026-11-30 (read back).\nThe panel says Connected only for a confirmed connection.")
  check(`C1 POSITIVE CONTROL — the finder flags an undated 'is applied', an undated 'connected', a dated simulation 'connected' and an undated 'verified', and passes the negated and dated sentences (${planted.length} of 4)`, planted.length === 4, planted)
  let migFiles: string[] = []
  try { migFiles = readdirSync(join(ROOT, "supabase/migrations")).filter((f) => isWave158Migration(f, firstLineOfMigration(f))) } catch { /* none */ }
  const headerLies = migFiles.filter((f) => { const h = raw(`supabase/migrations/${f}`).split("\n")[0]; return /APPLIED/i.test(h) && !HEADER_STATE.test(h) || /\bAPPLIED LIVE\b/.test(h) && /NOT APPLIED/.test(h) })
  const headerNone = migFiles.filter((f) => !HEADER_STATE.test(raw(`supabase/migrations/${f}`).split("\n")[0]))
  check(`C2 every Wave 158 migration file states its status in its first line — WRITTEN, NOT APPLIED or APPLIED LIVE <date> — and never both (${migFiles.length} files)`, migFiles.length >= 1 && headerLies.length === 0 && headerNone.length === 0, { headerLies, headerNone })
  check("C2 POSITIVE CONTROL — an undated 'APPLIED LIVE' first line and a 'WRITTEN, NOT APPLIED … APPLIED LIVE' first line are refused", !HEADER_STATE.test("-- APPLIED LIVE via MCP") && /NOT APPLIED/.test("-- WRITTEN, NOT APPLIED; APPLIED LIVE 2026-12-03") && HEADER_STATE.test("-- APPLIED LIVE 2026-12-03 via Supabase MCP"))
  const note = typeof lib.configurationNote === "function" ? lib.configurationNote(9, 9) : ""
  check("C3 UI — the go-live board note (configurationNote, DRIVEN) names the five states and the CURRENT sheet, prints no GO, no release claim and no undated live claim",
    FIVE.every((k) => note.includes(k)) && note.includes(rules.OWNER_ACTION_SHEET ?? "∅") && note.includes(W158) && !/\bGO\b/.test(note) && lib.releaseClaimAllowed(note, false) && undatedLiveClaims(note).length === 0, note)
  const truth = await load("lib/connections/connection-truth.ts")
  if (typeof truth.connectionTruthOfCredential === "function") {
    const T = truth.connectionTruthOfCredential
    const sim = [T({ is_active: true, test_status: "simulated" }), T({ is_active: true, status: "simulated" }), T({ is_active: true, test_status: "mock_pass" }), T({ is_active: true })]
    check(`C4 a SIMULATED / mocked / merely saved credential never reads Connected (connectionTruthOfCredential, DRIVEN: ${sim.join(", ")})`, sim.every((x: string) => x !== "confirmed" && truth.CONNECTION_TRUTH_LABEL[x] !== "Connected"), sim)
    check("C4 POSITIVE CONTROL — a provider-confirmed credential (test_status pass) reads Connected", T({ is_active: true, test_status: "pass" }) === "confirmed" && truth.CONNECTION_TRUTH_LABEL.confirmed === "Connected")
  } else check("C4 the one connection-truth rule loads", false)
  const spec = (k: string) => lib.RELEASE_STATES.find((s: any) => s.key === k)
  const row = (k: string, over: Record<string, string> = {}) => ({ state: k, status: "MET", date: "2026-12-04", origin: spec(k).specimen.origin, reader: spec(k).specimen.reader, evidence: spec(k).specimen.evidence, ...over })
  const pub = (over: Record<string, string>, others = true) => lib.releaseStateVerdict("PUBLIC RELEASE AUTHORIZED", row("PUBLIC RELEASE AUTHORIZED", over), { openBlockers: [], otherStatesMet: others }).met
  const cg = spec("CODE GREEN").specimen.evidence
  check("C5 a green CI never sets PUBLIC RELEASE AUTHORIZED: origin ci, the CI evidence under the owner's name, 'go' resting on a green chain, and the owner's go while the other four are unmet are all refused (DRIVEN)",
    !pub({ origin: "ci", evidence: cg }) && !pub({ origin: "owner", evidence: `owner: go — ${cg}` }) && !pub({ evidence: "owner: go, CI is green and npm run guard passed" }) && !pub({}, false))
  check("C5 POSITIVE CONTROL — the owner's own go with the other four states met is MET", pub({}))
  const prev = (over: Record<string, string>) => lib.releaseStateVerdict("PREVIEW LIVE VERIFIED", row("PREVIEW LIVE VERIFIED", over), { openBlockers: [] }).met
  check("C6 a simulated preview journey never sets PREVIEW LIVE VERIFIED ('simulated', 'in-memory canary', origin simulated refused); the deployment specimen is accepted (control)",
    !prev({ evidence: `${spec("PREVIEW LIVE VERIFIED").specimen.evidence}; journeys simulated in-memory` }) && !prev({ origin: "simulated" }) && prev({}))
}

// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
async function sectionD() {
  section("§D the superseded sheets — their CODE GREEN rows certify nothing")
  const honest = typeof rules.supersededRowHonest === "function" ? rules.supersededRowHonest : null
  const sup: string[] = Array.isArray(rules.SUPERSEDED_OWNER_SHEETS) ? rules.SUPERSEDED_OWNER_SHEETS : []
  check(`D1 the release rules name the superseded sheets (${sup.join(", ") || "none"}) and the rule that judges their rows`, sup.includes(W157) && sup.includes(W156) && !!honest)
  if (!honest || typeof rules.codeShaFreshness !== "function") return
  const fresh = rules.codeShaFreshness(ROOT)
  for (const f of sup) {
    const r = lib.parseReleaseStateTable(raw(f)).get("CODE GREEN")
    const sha = r ? lib.codeGreenSha(r.evidence) : null
    const fr = sha ? fresh(sha) : "none named"
    check(`D2 ${f}: the CODE GREEN row reads NOT MET and says superseded, and the commit it names (${sha?.slice(0, 8) ?? "none"}) is not this tree (${fr})`, honest(r) && fr !== "fresh", r)
  }
  const old = lib.parseReleaseStateTable(raw(W157)).get("CODE GREEN")
  check("D2 the Wave 157 row keeps naming 37d3bb83 as the PRE-Wave-158 tree and points at the Wave 158 sheet", /37d3bb83fa51b38f10f205ab1b6fd227a3343fd5/.test(old?.evidence ?? "") && /PRE-Wave-158/.test(old?.evidence ?? "") && /WAVE158-OWNER-ACTION-SHEET\.md/.test(old?.evidence ?? ""), old?.evidence)
  check("D3 POSITIVE CONTROL — a superseded row left reading MET, and a NOT MET row that does not say superseded or pending, are both refused; the honest row passes",
    !honest({ status: "MET", evidence: "superseded head 968ce599 GUARD_EXIT=0 run 123456789" }) && !honest({ status: "NOT MET", evidence: "the tree is fine" }) && honest({ status: "NOT MET", evidence: "superseded (wave 158)" }) && !honest(undefined))
}

async function main() {
  console.log(`wave158-n-guard — ROOT=${ROOT}`)
  lib = await load("lib/platform/go-live-readiness.ts")
  rules = await load("scripts/release-rules.ts")
  if (typeof lib.releaseStateVerdict !== "function" || typeof lib.parseReleaseStateTable !== "function") check("the release-state rule loads", false)
  else for (const [name, fn] of [["§A", sectionA], ["§B", sectionB], ["§C", sectionC], ["§D", sectionD]] as Array<[string, () => Promise<void>]>) {
    try { await fn() } catch (e) { check(`${name} ran to completion`, false, (e as Error)?.stack?.split("\n").slice(0, 4).join(" | ")) }
  }
  const sheet = raw(W158)
  const tally = (re: RegExp) => (sheet.match(re) ?? []).length
  console.log(`\nSHEET: ${steps(sheet).length} steps · release states NOT MET ${tally(/^\| (?:CODE GREEN|SECURITY READBACK GREEN|LEGAL\/LICENSING READY|PREVIEW LIVE VERIFIED|PUBLIC RELEASE AUTHORIZED) \| NOT MET \|/gm)} / MET ${tally(/^\| (?:CODE GREEN|SECURITY READBACK GREEN|LEGAL\/LICENSING READY|PREVIEW LIVE VERIFIED|PUBLIC RELEASE AUTHORIZED) \| MET \|/gm)} · table rows reading NOT MET ${tally(/^\|[^\n]*\bNOT MET\b[^\n]*\|$/gm)} · NOT RUN ${tally(/^\|[^\n]*\bNOT RUN\b[^\n]*\|$/gm)}`)
  console.log(`\n${passed} passed, ${failed} failed`)
  console.log(failed ? "WAVE158_N_FAIL" : "WAVE158_N_PASS")
  console.log("BLIND SPOTS:")
  console.log("  · §A drives the real freshness reader on throwaway repositories; the real sheet's CODE GREEN is judged against this checkout. In a SHALLOW clone without the certified commit the row is refused (by design) — the jobs that run the chain check out full history.")
  console.log("  · The four live states are judged with no blocker open (a MET must survive the rule even then); which owner obligations are open is test:release-blockers §H's derivation, not repeated here.")
  console.log("  · The undated-live-claim finder judges words: a claim split across two sentences, or a negation that does not govern the claim, is not seen. Its scope is the Wave 158 sheet, the Wave 158 migration headers and the go-live board note.")
  console.log("  · Migration status lines are compared with each FILE's first line — a directory read. Whether a migration exists on the live project needs a live read by the owner/integrator; nothing here reads the database.")
  console.log("  · Nothing here reads GitHub, Vercel, a vendor or counsel. Every MET in §A is a fixture.")
  if (failed) { console.log(`FAILED:\n  - ${fails.join("\n  - ")}`); process.exit(1) }
}
main().catch((e) => { console.error(e); process.exit(1) })
