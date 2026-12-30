/**
 * The tenant's fonts inside a render. The faces are the repository's own OFL files (public/fonts) — a render never
 * fetches a font from the network (lib/remotion/render-failure-census.ts: one unreachable font host failed every render).
 * The tenant's brand-kit font picks the headline face (resolveBrandFonts).
 */
import { useEffect, useState } from "react"
import { continueRender, delayRender, staticFile } from "remotion"
import { resolveBrandFonts } from "../../lib/video/cinema-finish"

const FACES = [
  ["OS Inter", "fonts/inter/inter-latin-wght-normal.woff2", "100 900"],
  ["OS Newsreader", "fonts/newsreader/newsreader-latin-wght-normal.woff2", "200 800"],
] as const

export function useTenantFonts(family?: string | null): { body: string; display: string } {
  const [handle] = useState(() => delayRender("tenant fonts"))
  useEffect(() => {
    Promise.all(FACES.map(async ([name, file, weight]) => {
      const face = new FontFace(name, `url(${staticFile(file)}) format("woff2")`, { weight })
      document.fonts.add(await face.load())
    }))
      .catch((e: unknown) => console.warn("[tenant-font] the hosted faces did not load; the system stack is used:", e))
      .finally(() => continueRender(handle))
  }, [handle])
  const { body, display, note } = resolveBrandFonts(family)
  if (note) console.warn(`[tenant-font] ${note}`)
  return { body, display }
}
