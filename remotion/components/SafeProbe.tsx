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
      const boxes: Array<{ text: string; top: number; bottom: number; left: number; right: number; demo: boolean; caption?: boolean }> = []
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
        if (r.height > 0) boxes.push({ text, top: (r.top - base.top) / base.height, bottom: (r.bottom - base.top) / base.height, left: r.left, right: r.right, demo: !!el.closest('[data-safe="demo"]'), caption: !!el.closest("[data-caption]") })
      }
      for (const el of Array.from(document.querySelectorAll('[data-safe="logo"]'))) {
        const root = document.querySelector("#remotion-canvas")
        const base = root ? root.getBoundingClientRect() : { top: 0, height: window.innerHeight }
        const r = el.getBoundingClientRect()
        if (r.height > 0) boxes.push({ text: "LOGO", top: (r.top - base.top) / base.height, bottom: (r.bottom - base.top) / base.height, left: r.left, right: r.right, demo: false })
      }
      // Outro elements: their box, type size, ink and the flat colour behind them.
      const elements: Array<Record<string, unknown>> = []
      for (const el of Array.from(document.querySelectorAll("[data-el]"))) {
        const root = document.querySelector("#remotion-canvas")
        const base = root ? root.getBoundingClientRect() : { top: 0, left: 0, height: window.innerHeight, width: window.innerWidth }
        const r = el.getBoundingClientRect()
        let opacity = 1
        for (let e: Element | null = el; e; e = e.parentElement) opacity *= Number(getComputedStyle(e).opacity)
        const words = Array.from(el.querySelectorAll("*")).concat(el).filter((n) => Array.from(n.childNodes).some((c) => c.nodeType === 3 && c.textContent?.trim()) && !n.closest("svg"))
        elements.push({ el: el.getAttribute("data-el"), opacity, ai: !!el.querySelector("[data-ai]"), text: el.textContent,
          top: (r.top - base.top) / base.height, bottom: (r.bottom - base.top) / base.height, left: (r.left - base.left) / base.width, right: (r.right - base.left) / base.width,
          words: words.map((n) => ({ size: parseFloat(getComputedStyle(n).fontSize) / (base.height / (document.querySelector("#remotion-canvas")?.clientHeight || base.height)), color: getComputedStyle(n).color, qr: !!n.closest('[style*="rgba(255, 255, 255, 0.96)"]') })),
          bg: el.closest("[data-bg]")?.getAttribute("data-bg") ?? null })
      }
      console.log(`ELEMENTS ${JSON.stringify({ frame, elements })}`)
      console.log(`SAFEBOX ${JSON.stringify({ frame, boxes })}`)
      if (handle !== null) continueRender(handle)
    })
  }, [on, frame, handle])
  return null
}
