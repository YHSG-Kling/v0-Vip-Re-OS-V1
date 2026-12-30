/**
 * One listing photo filling the frame, cropped on its saved focus point with a slow push (lib/video/cinema-finish.ts photoFit).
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
  // A slow push with a slight travel across the focus point, never past an edge of the photo.
  const drift = (p - 0.5) * direction * (w > width * 1.3 ? 0.05 : 0.015)
  const left = clamp(width / 2 - (f.x + drift) * w, width - w, 0)
  const top = clamp(height / 2 - f.y * h, height - h, 0)
  return (
    <AbsoluteFill style={{ clipPath: clip, overflow: "hidden" }}>
      <SafeImg src={src} style={{ position: "absolute", width: w, height: h, maxWidth: "none", left, top, filter }} />
    </AbsoluteFill>
  )
}
