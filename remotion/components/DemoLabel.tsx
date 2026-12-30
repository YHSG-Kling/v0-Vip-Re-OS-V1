/** Every frame of a demo render says so (OI-W160: AI images are never a real listing photo). ONE header line: the
 *  brokerage and the label together, inside the safe zone. */
import { useCurrentFrame, useVideoConfig } from "remotion"
import { cinemaFrame } from "../../lib/video/cinema-finish"

export const DemoLabel: React.FC<{ photoSource?: string | null; brokerageName?: string | null; hiddenFromFrame?: number }> = ({ photoSource, brokerageName, hiddenFromFrame }) => {
  const frame = useCurrentFrame()
  const { width, height } = useVideoConfig()
  // From the end card on, the same words sit in its compliance band.
  if (photoSource !== "ai_generated_demo" || frame >= (hiddenFromFrame ?? Infinity)) return null
  const { safe, type } = cinemaFrame(width, height)
  return (
    <div data-safe="demo" style={{ position: "absolute", left: safe.left, top: safe.top, maxWidth: width - safe.left - safe.right, whiteSpace: "nowrap", padding: "6px 12px", borderRadius: 8, backgroundColor: "rgba(10,16,24,0.72)", color: "#fff", fontSize: Math.max(24, Math.round(type.caption * 0.74)), fontWeight: 600 }}>
      {brokerageName ? `${brokerageName} · ` : ""}Demo — AI-generated, fictional property
    </div>
  )
}
