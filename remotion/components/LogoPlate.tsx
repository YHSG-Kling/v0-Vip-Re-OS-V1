/** The brokerage's or team's logo on a light plate, readable on a phone over any photo or brand colour (OI-W160-13). */
import { useVideoConfig } from "remotion"
import { SafeImg } from "./SafeImg"

export const LogoPlate: React.FC<{ src?: string | null; center?: boolean; marginBottom?: number }> = ({ src, center, marginBottom = 24 }) => {
  const { width, height } = useVideoConfig()
  if (!src) return null
  const logo = Math.round(Math.min(width, height) * 0.09)
  return (
    <div data-safe="logo" style={{ display: "block", width: "fit-content", margin: `0 ${center ? "auto" : 0} ${marginBottom}px`, padding: Math.round(logo * 0.16), borderRadius: 14, backgroundColor: "rgba(255,255,255,0.94)" }}>
      <SafeImg src={src} style={{ display: "block", height: logo, maxWidth: Math.round(width * 0.55), objectFit: "contain" }} />
    </div>
  )
}
