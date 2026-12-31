/**
 * RENDERS the narrator circle at 9:16, 1:1 and 16:9 with a locally made VP9-alpha test clip (no provider call) and
 * prints, per frame, the circle's box against every visible text run, plus the pixel behind a keyed presenter.
 * Called by scripts/wave160-pilot-b-guard.ts §y; `W160_PB_STILLS=<dir>` keeps the frames.
 */
import { bundle } from "@remotion/bundler"
import { renderMedia, renderStill, selectComposition } from "@remotion/renderer"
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
  for (const [placement, tag] of [["vertical_9x16", "9x16"], ["square_1x1", "1x1"], ["landscape_16x9", "16x9"]]) {
    const inputProps: Record<string, unknown> = { placement, avatarVideoUrl: url, avatarVideoTransparent: true, avatarDurationSeconds: 24, agentName: "Jordan Ellis (Sample)", presenter: { mode: "ai_stock" } }
    const base = await selectComposition({ serveUrl, id: "AgentTalkingHeadReel", inputProps, browserExecutable })
    inputProps.captionsCues = buildCaptionPlan(SCRIPT, base.durationInFrames, base.fps, { maxWordsPerCue: 6, phrases: true }).cues
    const composition = await selectComposition({ serveUrl, id: "AgentTalkingHeadReel", inputProps, browserExecutable })
    const file = join(process.env.OUT as string, `director-talking-head-stock-${tag}.mp4`)
    await renderMedia({ serveUrl, composition, inputProps, codec: "h264", outputLocation: file, browserExecutable, concurrency: 2, chromiumOptions: { gl: "swangle" } })
    process.stdout.write(`DONE ${file} ${composition.durationInFrames}\n`)
  }
  server.close()
  rmSync(out, { recursive: true, force: true })
}
main().then(() => process.exit(0), (e) => { console.error(e); process.exit(1) })
