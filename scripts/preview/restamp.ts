/**
 * scripts/preview/restamp.ts — replace the single-line caption strip on captures taken before stamp.ts wrapped it.
 *
 *   npx tsx scripts/preview/restamp.ts --out <screens/<tree>>
 *
 * A shot whose manifest record carries `labelPx` already has a wrapped strip and is left alone, so a second run changes
 * nothing. A shot without it was stamped by the old single-line strip, which was exactly 30 CSS px (30 × scale device px)
 * tall; that strip is cut off and a wrapped one is stamped in its place, and the record gains `labelPx`.
 */
import { readFileSync, writeFileSync, existsSync } from "node:fs"
import { join } from "node:path"
import type { ShotRecord } from "./capture"
import { restampLabel, captionFor } from "./stamp"

const argv = process.argv.slice(2)
const OUT = argv.includes("--out") ? argv[argv.indexOf("--out") + 1] : ""
if (!OUT) { console.error("--out is required"); process.exit(2) }

async function main() {
  const manifestPath = join(OUT, "manifest.json")
  const manifest = JSON.parse(readFileSync(manifestPath, "utf8")) as { tree: string; scale: number; shots: ShotRecord[] }
  const scale = Math.max(1, manifest.scale || 1)
  let done = 0, kept = 0, missing = 0
  for (const s of manifest.shots) {
    if (s.labelPx) { kept++; continue }
    const path = join(OUT, s.file)
    if (!existsSync(path)) { missing++; continue }
    s.labelPx = await restampLabel(path, captionFor(manifest.tree, s.page, s.variant, s.width, s.persona), scale, 30 * scale)
    done++
  }
  writeFileSync(manifestPath, JSON.stringify(manifest, null, 2))
  console.log(`restamped ${done}, already wrapped ${kept}, image missing ${missing}`)
}
main().catch((e) => { console.error(e); process.exit(1) })
