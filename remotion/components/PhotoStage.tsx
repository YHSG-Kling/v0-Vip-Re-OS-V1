/**
 * One listing photo in the frame, framed on its saved focus point (lib/video/cinema-finish.ts photoFit): a full-bleed
 * push-in where the pixels allow, else a wide band panned sideways over a blurred extension of the same photo.
 */
import { useEffect, useState } from "react"
import { AbsoluteFill, continueRender, delayRender, useVideoConfig } from "remotion"
import { photoFit } from "../../lib/video/cinema-finish"
import { SafeImg } from "./SafeImg"

function useNaturalSize(src: string): { w: number; h: number } | null {
  const [sizes, setSizes] = useState<Record<string, { w: number; h: number }>>({})
  const [handle] = useState(() => delayRender("photo size"))
  useEffect(() => {
    const img = new Image()
    const done = () => { if (img.naturalWidth) setSizes((s) => ({ ...s, [src]: { w: img.naturalWidth, h: img.naturalHeight } })); continueRender(handle) }
    img.onload = done
    img.onerror = done
    img.src = src
  }, [src, handle])
  return sizes[src] ?? null
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))

export const PhotoStage: React.FC<{ src: string; focus?: { x: number; y: number } | null; progress: number; direction?: 1 | -1; filter?: string; wipe?: number }> = ({ src, focus, progress, direction = 1, filter, wipe = 0 }) => {
  const { width, height } = useVideoConfig()
  const size = useNaturalSize(src)
  const f = focus ?? { x: 0.5, y: 0.5 }
  const clip = wipe > 0 ? `inset(0 0 0 ${wipe}%)` : undefined
  if (!size) return <AbsoluteFill style={{ clipPath: clip }}><SafeImg src={src} style={{ width: "100%", height: "100%", objectFit: "cover", filter }} /></AbsoluteFill>
  const fit = photoFit(size.w, size.h, width, height)
  const p = clamp(progress, 0, 1)
  const scale = fit.from + (fit.to - fit.from) * p
  const w = size.w * scale, h = size.h * scale
  // The pan travels across the focus point, never past an edge of the photo.
  const drift = (p - 0.5) * direction * (w > width * 1.3 ? Math.min(0.22, (w - width) / w) : 0.02)
  const left = clamp(width / 2 - (f.x + drift) * w, width - w, 0)
  const top = fit.layered ? Math.round(height * 0.44 - h / 2) : clamp(height / 2 - f.y * h, height - h, 0)
  return (
    <AbsoluteFill style={{ clipPath: clip, overflow: "hidden" }}>
      {fit.layered && (
        <SafeImg src={src} style={{ position: "absolute", width: "100%", height: "100%", objectFit: "cover", objectPosition: `${f.x * 100}% ${f.y * 100}%`, scale: 1.25, translate: `${Math.round((0.5 - p) * direction * width * 0.05)}px 0`, filter: "blur(36px) brightness(0.62) saturate(1.1)" }} />
      )}
      <SafeImg src={src} style={{ position: "absolute", width: w, height: h, maxWidth: "none", left, top, filter, boxShadow: fit.layered ? "0 24px 70px rgba(0,0,0,0.45)" : undefined }} />
    </AbsoluteFill>
  )
}
