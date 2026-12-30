/**
 * Renders the two 9:16 compositions with the safe-area probe on and prints the box of every visible text run, as a
 * fraction of the frame. Called by scripts/wave160-pilot-b-guard.ts §s (a child process: the bundler cannot run under
 * the react-server condition). Fictional identities; no provider is called.
 */
import { bundle } from "@remotion/bundler"
import { renderStill, selectComposition } from "@remotion/renderer"
import { mkdtempSync, readFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { buildCaptionPlan } from "../lib/video/caption-plan"

const ROOT = join(fileURLToPath(new URL(".", import.meta.url)), "..")

async function main() {
  const browserExecutable = process.env.REMOTION_BROWSER as string
  const out = mkdtempSync(join(tmpdir(), "w160-safe-"))
  const serveUrl = await bundle({ entryPoint: join(ROOT, "remotion/index.ts"), outDir: join(out, "bundle") })
  const photo = `data:image/jpeg;base64,${readFileSync(join(ROOT, "public/beautiful-home-exterior.jpg")).toString("base64")}`
  const brand = { primaryColor: "#14213D", accentColor: "#E9B44C", brokerageName: "Harborline Realty (Sample)", licenseLine: "ST License # SAMPLE-000", showEhoMark: true, agentName: "Jordan Avery (Sample)", agentPhone: "(555) 010-0148", agentPhotoUrl: photo, fontFamily: "Newsreader", logoUrl: photo }
  const qr = await (await import("qrcode")).default.toDataURL("https://example.test/wave160-pilot", { margin: 1 })
  const jobs = [
    { id: "JustListedReel", script: "Just listed at 48 Harbor View Drive in Sampleton. Four bedrooms, three baths, and two thousand six hundred square feet. Offered at eight hundred forty-nine thousand dollars.", props: { hook: "Just listed", address: "48 Harbor View Drive", cityState: "Sampleton, ST", price: "$849,000", bedrooms: "4", bathrooms: "3", sqft: "2,600", imageUrls: [photo, photo, photo], brand, qrCodeDataUrl: qr, qrCaption: "Scan to tour" } },
    { id: "NewsletterDigestVideo", script: "Here is what Sampleton homes did last month. The median price was five hundred twelve thousand dollars. A typical home took twenty-four days on the market. There are one hundred thirty-six homes listed right now.", props: { subject: "Sampleton homes last month", marketBeat: "Median price $512K", sectionTitles: ["Market Update", "New Listings"], brand, qrCodeDataUrl: qr, qrCaption: "Scan to read", figures: { area: "Sampleton", source: "recorded market data", asOf: "Dec 30, 2026", figures: [{ key: "median_sale_price", label: "Median sale price", value: "$512,000", raw: 512000, window: "period ending Dec 30, 2026" }, { key: "dom", label: "Average days on market", value: "24", raw: 24, window: "reported for Dec 30, 2026" }, { key: "active", label: "Active listings", value: "136", raw: 136, window: "snapshot on Dec 30, 2026" }] } } },
  ]
  for (const [j, placement] of jobs.flatMap((job) => [[job, "vertical_9x16"], [job, "square_1x1"], [job, "landscape_16x9"]] as const)) {
    // 9:16 is rendered as the render routes do it: with no placement.
    const inputProps: Record<string, unknown> = { ...j.props, ...(placement === "vertical_9x16" ? {} : { placement }), measureSafeArea: true, photoSource: "ai_generated_demo" }
    const base = await selectComposition({ serveUrl, id: j.id, inputProps, browserExecutable })
    inputProps.captionsCues = buildCaptionPlan(j.script, base.durationInFrames, base.fps, { maxWordsPerCue: 6, phrases: true }).cues
    const composition = await selectComposition({ serveUrl, id: j.id, inputProps, browserExecutable })
    const n = composition.durationInFrames
    // The outro: mid-offer, the end card settled, 1.5 s before the end and the last frame.
    const frames = [0, 0.15, 0.25, 0.35, 0.45, 0.55, 0.65, 0.75, 0.77, 0.8].map((at) => Math.floor((n - 1) * at))
    for (const frame of [...frames, n - 150, n - 80, n - 46, n - 1]) {
      await renderStill({
        serveUrl, composition, inputProps, frame, output: join(out, "f.png"), browserExecutable, chromiumOptions: { gl: "swangle" },
        onBrowserLog: (l) => { if (l.text.startsWith("ELEMENTS ")) process.stdout.write(`ELEMENTS ${JSON.stringify({ id: j.id, placement, width: composition.width, height: composition.height, duration: n, ...JSON.parse(l.text.slice(9)) })}\n`)
          if (l.text.startsWith("SAFEBOX ")) process.stdout.write(`SAFEBOX ${JSON.stringify({ id: j.id, wide: placement === "landscape_16x9", square: placement === "square_1x1", ...JSON.parse(l.text.slice(8)) })}\n`) },
      })
    }
  }
  rmSync(out, { recursive: true, force: true })
}
main().then(() => process.exit(0), (e) => { console.error(e); process.exit(1) })
