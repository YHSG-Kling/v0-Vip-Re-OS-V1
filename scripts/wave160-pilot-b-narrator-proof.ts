/**
 * RENDERS the narrator circle at 9:16, 1:1 and 16:9 with a locally made VP9-alpha test clip (no provider call) and
 * prints, per frame, the circle's box against every visible text run, plus the pixel behind a keyed presenter.
 * Called by scripts/wave160-pilot-b-guard.ts §y; `W160_PB_STILLS=<dir>` keeps the frames.
 */
import { bundle } from "@remotion/bundler"
import { renderStill, selectComposition } from "@remotion/renderer"
import { execFileSync } from "node:child_process"
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs"
import { createServer } from "node:http"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { buildCaptionPlan } from "../lib/video/caption-plan"

const ROOT = join(fileURLToPath(new URL(".", import.meta.url)), "..")
// W160_PB_LABEL=1: every composition that can show a generated presenter, three ways: the clip with no presenter staged,
// a stock presenter, and real footage (the agent's photo, no clip).
const LABEL = process.env.W160_PB_LABEL === "1"
const IDS = (process.env.W160_PB_IDS ?? (LABEL
  ? "AgentExplainerReel,AgentTalkingHeadReel,BuyerConsultationSlide,ComingSoonReel,EquityReportReel,ExplainerAnimReel,ListingPresentationSlide,ListingSectionReel,MarketUpdateReel,NeighborhoodSpotlightReel,PartnersMeetingReel,TeammateExplainerReel,TestimonialReel"
  : "MarketUpdateReel,TestimonialReel,NeighborhoodSpotlightReel,ExplainerAnimReel,AgentExplainerReel,EquityReportReel,ComingSoonReel,PartnersMeetingReel")).split(",")
const SCRIPT = "Homes in Sampleton took twenty four days to sell last month, and there are one hundred thirty six listed right now."

async function main() {
  const browserExecutable = process.env.REMOTION_BROWSER as string
  const out = mkdtempSync(join(tmpdir(), "w160-pip-"))
  const keep = process.env.W160_PB_STILLS
  if (keep) mkdirSync(keep, { recursive: true })
  // A head and shoulders in magenta on nothing: the alpha is the only thing that can show what is behind it.
  const clip = join(out, "presenter.webm")
  execFileSync("ffmpeg", ["-v", "error", "-y", "-f", "lavfi", "-i", "color=c=magenta:s=512x512:r=30:d=24,format=yuva420p,geq=lum='lum(X,Y)':cb='cb(X,Y)':cr='cr(X,Y)':a='255*gt(lt(hypot(X-256,Y-190),110)+lt(hypot((X-256)/1.6,Y-500),140),0)'", "-c:v", "libvpx-vp9", "-pix_fmt", "yuva420p", "-auto-alt-ref", "0", "-deadline", "realtime", "-cpu-used", "8", clip])
  const bytes = readFileSync(clip)
  const server = createServer((req, res) => {
    const m = /bytes=(\d+)-(\d*)/.exec(req.headers.range ?? "")
    const from = m ? Number(m[1]) : 0, to = m && m[2] ? Number(m[2]) : bytes.length - 1
    res.writeHead(m ? 206 : 200, { "content-type": "video/webm", "access-control-allow-origin": "*", "accept-ranges": "bytes", "content-length": to - from + 1, ...(m ? { "content-range": `bytes ${from}-${to}/${bytes.length}` } : {}) })
    res.end(bytes.subarray(from, to + 1))
  })
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r))
  const url = `http://127.0.0.1:${(server.address() as { port: number }).port}/presenter.webm`
  const serveUrl = await bundle({ entryPoint: join(ROOT, "remotion/index.ts"), outDir: join(out, "bundle") })
  for (const id of IDS) for (const placement of ["vertical_9x16", "square_1x1", "landscape_16x9"]) for (const variant of LABEL ? (placement === "vertical_9x16" ? ["unstated", "stock", "real", "unplaced"] : ["unstated", "stock", "real"]) : id === "MarketUpdateReel" ? ["keyed", "ring"] : ["keyed"]) {
    const keyed = variant !== "ring"
    const inputProps: Record<string, unknown> = { placement, measureSafeArea: true, avatarVideoUrl: url, avatarVideoTransparent: keyed, avatarDurationSeconds: 24, agentName: "Jordan Ellis (Sample)", ...(variant === "unplaced" ? { placement: undefined } : {}), ...(variant === "stock" ? { presenter: { mode: "ai_stock" } } : {}), ...(variant === "real" ? { avatarVideoUrl: null, agentPhotoUrl: "data:image/gif;base64,R0lGODlhAQABAIAAAP///wAAACwAAAAAAQABAAACAkQBADs=" } : {}) }
    const base = await selectComposition({ serveUrl, id, inputProps, browserExecutable })
    inputProps.captionsCues = buildCaptionPlan(SCRIPT, base.durationInFrames, base.fps, { maxWordsPerCue: 6, phrases: true }).cues
    const composition = await selectComposition({ serveUrl, id, inputProps, browserExecutable })
    // Testimonial's presenter is on screen for its reaction window only.
    const frame = Math.floor(composition.durationInFrames * (id === "TestimonialReel" ? 0.75 : 0.5))
    const png = join(out, "f.png")
    let elements: Array<{ el: string; top: number; bottom: number; left: number; right: number }> = [], boxes: unknown[] = []
    await renderStill({ serveUrl, composition, inputProps, frame, output: png, browserExecutable, chromiumOptions: { gl: "swangle" },
      onBrowserLog: (l) => { if (l.text.startsWith("ELEMENTS ")) elements = JSON.parse(l.text.slice(9)).elements
        if (l.text.startsWith("SAFEBOX ")) boxes = JSON.parse(l.text.slice(8)).boxes } })
    const narrator = elements.find((e) => e.el === "narrator") ?? null
    const pixel = (x: number, y: number) => [...execFileSync("ffmpeg", ["-v", "error", "-i", png, "-vf", `crop=1:1:${Math.round(x)}:${Math.round(y)},format=rgb24`, "-f", "rawvideo", "-"])]
    const behind = narrator ? pixel(narrator.left * composition.width + 6, narrator.top * composition.height + 6) : null
    const figure = narrator ? pixel((narrator.left + narrator.right) / 2 * composition.width, narrator.bottom * composition.height - (narrator.bottom - narrator.top) * composition.height * 0.2) : null
    if (keep) copyFileSync(png, join(keep, `${id}-${placement}${LABEL ? `-${variant}` : keyed ? "-keyed" : ""}.png`))
    process.stdout.write(`PIP ${JSON.stringify({ id, placement, variant, keyed, width: composition.width, height: composition.height, narrator, boxes, behind, figure })}\n`)
  }
  server.close()
  rmSync(out, { recursive: true, force: true })
}
main().then(() => process.exit(0), (e) => { console.error(e); process.exit(1) })
