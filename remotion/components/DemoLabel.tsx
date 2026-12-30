/** Every frame of a demo render says so (OI-W160: AI images are never a real listing photo). Inside the safe zone. */
import { useVideoConfig } from "remotion"
import { cinemaFrame } from "../../lib/video/cinema-finish"

export const DemoLabel: React.FC<{ photoSource?: string | null }> = ({ photoSource }) => {
  const { width, height } = useVideoConfig()
  if (photoSource !== "ai_generated_demo") return null
  const { safe, type } = cinemaFrame(width, height)
  return (
    <div data-safe="demo" style={{ position: "absolute", left: safe.left, top: safe.top + Math.round(Math.min(width, height) * 0.1), padding: "6px 12px", borderRadius: 8, backgroundColor: "rgba(10,16,24,0.72)", color: "#fff", fontSize: Math.max(24, Math.round(type.caption * 0.8)), fontWeight: 600 }}>
      Demo — AI-generated, fictional property
    </div>
  )
}
