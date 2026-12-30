/**
 * GENERATOR — lib/compliance-rules/split-state-zip-zones.json (wave 160, lane TZC). Never hand-edit that file.
 *
 * Owner ruling, 2026-12-30: "since some states are in 2 different timezones, it should be further narrowed by county for caling
 * hours."
 *
 * SOURCES
 *   · 49 CFR Part 71, Standard Time Zone Boundaries (eCFR, current as downloaded 2026-12-30) — encoded by county in
 *     lib/compliance-rules/split-state-county-zones.json (each row names its § 71.x section; `split` = the line, or for Arizona a
 *     second observed clock (§ 71.2 exemption; Navajo Nation), runs inside the county).
 *   · U.S. Census Bureau 2020 ZCTA-to-county relationship file (tab20_zcta520_county20_natl.txt, pipe-delimited; 2020 vintage,
 *     downloaded 2026-12-30).
 *
 * RULE, per split state: a ZIP area (ZCTA) whose land in that state is wholly in counties keeping one clock takes that county
 * (the zone is read from the county table); one touching a `split` county, or counties of two clocks, is "straddling" — the
 * reader holds it to every zone of the state. A ZIP not listed (PO-box and new ZIPs have no ZCTA) is unknown, same treatment.
 *
 * FILE SHAPE: states[ST][countyFips | countyFips~ | "straddling"] = ZIP ranges ("32501-32509,32514"); `~` = the ZIP also has
 * land in neighbouring counties on the same clock (the key is the county with the most of it). Every known ZCTA is listed, so
 * "in the state's primary zone" and "unknown" are never the same answer.
 *
 * USAGE
 *   tsx scripts/generate-split-state-zip-zones.ts --source <zcta_county.txt>            write
 *   tsx scripts/generate-split-state-zip-zones.ts --check [--source <zcta_county.txt>]  fail on a hand edit, or on a county table
 *     edited without regenerating (digest); with --source also regenerate and compare byte for byte.
 *   [--file <path>] checks or writes another copy of the generated file.
 */
import { createHash } from "node:crypto"
import { readFileSync, writeFileSync } from "node:fs"
import { dirname, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..")
const COUNTIES = join(ROOT, "lib/compliance-rules/split-state-county-zones.json")
const arg = (name: string): string | null => { const i = process.argv.indexOf(name); return i > 0 ? resolve(process.argv[i + 1] ?? "") : null }
const OUT = arg("--file") ?? join(ROOT, "lib/compliance-rules/split-state-zip-zones.json")

interface County { state: string; fips: string; county: string; zone: string; section: string; split?: boolean }

/** A zone's clock: its January and July offsets. Louisville and New York are one clock; Phoenix and Denver are not. */
const clock = (zone: string): string => ["2027-01-15T12:00:00Z", "2027-07-15T12:00:00Z"]
  .map((d) => new Intl.DateTimeFormat("en-US", { timeZone: zone, timeZoneName: "longOffset" }).formatToParts(new Date(d)).find((p) => p.type === "timeZoneName")!.value).join("/")

const digest = (states: unknown): string => createHash("sha256").update(readFileSync(COUNTIES, "utf8")).update(JSON.stringify(states)).digest("hex")

function ranges(zips: string[]): string {
  const n = zips.map(Number).sort((a, b) => a - b)
  const pad = (v: number) => String(v).padStart(5, "0")
  const out: string[] = []
  for (let i = 0, j = 0; i < n.length; i = j + 1) {
    for (j = i; n[j + 1] === n[j] + 1; j++);
    out.push(i === j ? pad(n[i]) : `${pad(n[i])}-${pad(n[j])}`)
  }
  return out.join(",")
}

function build(source: string): string {
  const counties = new Map((JSON.parse(readFileSync(COUNTIES, "utf8")) as County[]).map((c) => [c.fips, c]))
  const [head, ...lines] = readFileSync(source, "utf8").replace(/^\uFEFF/, "").split(/\r?\n/)
  const col = (name: string) => { const i = head.split("|").indexOf(name); if (i < 0) throw new Error(`source has no ${name} column`); return i }
  const [Z, C, A] = [col("GEOID_ZCTA5_20"), col("GEOID_COUNTY_20"), col("AREALAND_PART")]
  const parts = new Map<string, Array<{ county: County; land: number }>>() // "ST|zip"
  for (const line of lines) {
    const f = line.split("|")
    const county = counties.get(f[C])
    if (!county || !f[Z]) continue
    const key = `${county.state}|${f[Z]}`
    parts.set(key, [...(parts.get(key) ?? []), { county, land: Number(f[A]) || 0 }])
  }
  const grouped: Record<string, Record<string, string[]>> = {}
  for (const [key, all] of parts) {
    const [state, zip] = key.split("|")
    const withLand = all.filter((p) => p.land > 0) // a water-only sliver holds nobody
    const use = (withLand.length ? withLand : all).sort((a, b) => b.land - a.land || a.county.fips.localeCompare(b.county.fips))
    const straddles = use.some((p) => p.county.split) || new Set(use.map((p) => clock(p.county.zone))).size > 1
    const bucket = straddles ? "straddling" : `${use[0].county.fips}${use.length > 1 ? "~" : ""}`
    ;((grouped[state] ??= {})[bucket] ??= []).push(zip)
  }
  if (!Object.keys(grouped).length) throw new Error("the source named no ZIP in a split state")
  const states = Object.fromEntries(Object.keys(grouped).sort().map((s) => [s, Object.fromEntries(Object.keys(grouped[s]).sort().map((k) => [k, ranges(grouped[s][k])]))]))
  const header = "GENERATED by scripts/generate-split-state-zip-zones.ts from 49 CFR Part 71 (eCFR, 2026-12-30, via split-state-county-zones.json) and the Census 2020 ZCTA-county relationship file (downloaded 2026-12-30). Do not edit."
  const body = Object.entries(states).map(([s, v]) => `${JSON.stringify(s)}:${JSON.stringify(v)}`).join(",\n")
  return `{"generated":${JSON.stringify(header)},\n"digest":"${digest(states)}",\n"states":{\n${body}\n}}\n`
}

const source = arg("--source")
if (process.argv.includes("--check")) {
  const text = readFileSync(OUT, "utf8")
  const file = JSON.parse(text) as { digest: string; states: unknown }
  const stale = digest(file.states) !== file.digest ? "its contents no longer match its digest (hand-edited, or the county table moved)"
    : source && build(source) !== text ? "regenerating from the source gives a different file" : null
  if (stale) { console.error(`STALE ${OUT}: ${stale}. Regenerate with --source.`); process.exit(1) }
  console.log(`OK ${OUT}: digest matches${source ? " and the source regenerates it byte for byte" : " (no --source: not rebuilt from the Census file)"}`)
} else {
  if (!source) { console.error("--source <zcta_county.txt> is required to write"); process.exit(2) }
  writeFileSync(OUT, build(source))
  console.log(`wrote ${OUT}`)
}
