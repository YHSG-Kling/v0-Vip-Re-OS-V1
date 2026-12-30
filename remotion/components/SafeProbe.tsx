/**
 * Measures where the words of a frame really land. With `measureSafeArea` staged, every visible text run is logged with
 * its box as a fraction of the frame, for scripts/wave160-pilot-b-guard.ts §s. Without it, nothing runs.
 */
import { useLayoutEffect, useState } from "react"
import { continueRender, delayRender, useCurrentFrame } from "remotion"

export const SafeProbe: React.FC<{ on?: boolean }> = ({ on }) => {
  const frame = useCurrentFrame()
  const [handle] = useState(() => (on ? delayRender("safe-area probe") : null))
  useLayoutEffect(() => {
    if (!on) return
    void document.fonts.ready.then(() => new Promise((r) => setTimeout(r, 250))).then(() => {
      const boxes: Array<{ text: string; top: number; bottom: number; left: number; right: number; demo: boolean }> = []
      const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
      for (let n = walk.nextNode(); n; n = walk.nextNode()) {
        const text = String(n.textContent ?? "").trim()
        const el = n.parentElement
        if (!text || !el || el.closest("style,script,svg")) continue
        let opacity = 1
        for (let e: Element | null = el; e; e = e.parentElement) { const s = getComputedStyle(e); opacity *= s.display === "none" || s.visibility === "hidden" ? 0 : Number(s.opacity) }
        if (opacity < 0.05) continue
        const range = document.createRange(); range.selectNodeContents(n)
        const r = range.getBoundingClientRect()
        const root = el.closest("#remotion-canvas") ?? document.querySelector("#remotion-canvas")
        const base = root ? root.getBoundingClientRect() : { top: 0, height: window.innerHeight }
        if (r.height > 0) boxes.push({ text, top: (r.top - base.top) / base.height, bottom: (r.bottom - base.top) / base.height, left: r.left, right: r.right, demo: !!el.closest('[data-safe="demo"]') })
      }
      for (const el of Array.from(document.querySelectorAll('[data-safe="logo"]'))) {
        const root = document.querySelector("#remotion-canvas")
        const base = root ? root.getBoundingClientRect() : { top: 0, height: window.innerHeight }
        const r = el.getBoundingClientRect()
        if (r.height > 0) boxes.push({ text: "LOGO", top: (r.top - base.top) / base.height, bottom: (r.bottom - base.top) / base.height, left: r.left, right: r.right, demo: false })
      }
      console.log(`SAFEBOX ${JSON.stringify({ frame, boxes })}`)
      if (handle !== null) continueRender(handle)
    })
  }, [on, frame, handle])
  return null
}
